use tauri::image::Image;

/// The provider's colour tells the slots apart. Grey is a slot that is used up; a red X over an empty meter is one whose sign-in expired.
const MUTED: (u8, u8, u8) = (142, 142, 147);
const RED: (u8, u8, u8) = (255, 59, 48);

pub struct BarSlot {
    /// What is used of each window of the account in use: 5 hours, then the week. Empty while nothing is known.
    pub shares: Vec<f64>,
    /// Whether the account in use can go on.
    pub usable: bool,
    pub needs_reauth: bool,
    pub usable_count: usize,
    pub brand_rgb: (u8, u8, u8),
}

fn digit_glyph(ch: char) -> [&'static str; 7] {
    match ch {
        '0' => ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
        '1' => ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
        '2' => ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
        '3' => ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
        '4' => ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
        '5' => ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
        '6' => ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
        '7' => ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
        '8' => ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
        'X' => ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
        '9' => ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
        _ => ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
    }
}

fn blend(buf: &mut [u8], w: usize, h: usize, x: i32, y: i32, r: u8, g: u8, b: u8, a: u8) {
    if x < 0 || x >= w as i32 || y < 0 || y >= h as i32 || a == 0 {
        return;
    }
    let idx = (y as usize * w + x as usize) * 4;
    let sa = a as f32 / 255.0;
    let da = buf[idx + 3] as f32 / 255.0;
    let oa = sa + da * (1.0 - sa);
    if oa <= 0.0 {
        return;
    }
    buf[idx] = ((r as f32 * sa + buf[idx] as f32 * da * (1.0 - sa)) / oa) as u8;
    buf[idx + 1] = ((g as f32 * sa + buf[idx + 1] as f32 * da * (1.0 - sa)) / oa) as u8;
    buf[idx + 2] = ((b as f32 * sa + buf[idx + 2] as f32 * da * (1.0 - sa)) / oa) as u8;
    buf[idx + 3] = (oa * 255.0) as u8;
}

/// A pill of width `pw`, of which only the first `shown` pixels are drawn.
#[allow(clippy::too_many_arguments)]
fn fill_pill(buf: &mut [u8], w: usize, h: usize, x0: i32, y0: i32, pw: i32, ph: i32, shown: i32, col: (u8, u8, u8, u8)) {
    if pw <= 0 || ph <= 0 {
        return;
    }
    let rad = ph as f32 / 2.0;
    for y in y0..(y0 + ph) {
        let cy = (y as f32 + 0.5) - (y0 as f32 + rad);
        for x in x0..(x0 + shown.min(pw)) {
            let fx = x as f32 + 0.5;
            let cx = if fx < x0 as f32 + rad {
                (x0 as f32 + rad) - fx
            } else if fx > (x0 + pw) as f32 - rad {
                fx - ((x0 + pw) as f32 - rad)
            } else {
                0.0
            };
            let dist = (cx * cx + cy * cy).sqrt();
            if dist <= rad - 0.5 {
                blend(buf, w, h, x, y, col.0, col.1, col.2, col.3);
            } else if dist < rad + 0.5 {
                let cov = (rad + 0.5 - dist).clamp(0.0, 1.0);
                blend(buf, w, h, x, y, col.0, col.1, col.2, (col.3 as f32 * cov) as u8);
            }
        }
    }
}

/// What stands for a slot and its colour: the number of usable accounts, or an X where none is left without a sign-in.
fn slot_look(slot: &BarSlot) -> (char, (u8, u8, u8)) {
    let out = !slot.usable || slot.usable_count == 0 || slot.shares.iter().any(|p| p.round() >= 100.0);
    match slot.usable_count {
        0 if slot.needs_reauth => ('X', RED),
        count => (if count <= 9 { (b'0' + count as u8) as char } else { '+' }, if out { MUTED } else { slot.brand_rgb }),
    }
}

/// A sign of `digit_glyph`, each of its points `scale` pixels wide and high.
#[allow(clippy::too_many_arguments)]
fn draw_glyph(buf: &mut [u8], w: usize, h: usize, x: i32, y: i32, scale: i32, sign: char, (r, g, b): (u8, u8, u8), alpha: f32) {
    for (row, line) in digit_glyph(sign).iter().enumerate() {
        for (col, _) in line.bytes().enumerate().filter(|(_, point)| *point == b'1') {
            for at in 0..scale * scale {
                blend(buf, w, h, x + col as i32 * scale + at % scale, y + row as i32 * scale + at / scale, r, g, b, (255.0 * alpha) as u8);
            }
        }
    }
}

/// One slot's meter: how much of the active account's quota is used. Two windows share its height, one under the other.
#[allow(clippy::too_many_arguments)]
fn draw_meter(buf: &mut [u8], w: usize, h: usize, x: i32, y: i32, mw: i32, mh: i32, slot: &BarSlot, alpha: f32) {
    let (sign, (r, g, b)) = slot_look(slot);
    let shares: &[f64] = if sign == 'X' { &[] } else { &slot.shares };
    let gap = if mh >= 8 { 2 } else { 1 };
    let (y, each) = if shares.len() > 1 { (y - 1, mh / 2) } else { (y, mh) };
    for row in 0..shares.len().clamp(1, 2) {
        let y = y + row as i32 * (each + gap);
        fill_pill(buf, w, h, x, y, mw, each, mw, (MUTED.0, MUTED.1, MUTED.2, 105));
        // A little use still shows; none stays empty.
        let shown = match shares.get(row) {
            Some(used) if *used > 0.0 => ((mw as f64 * used / 100.0).round() as i32).max(2),
            _ => 0,
        };
        fill_pill(buf, w, h, x, y, mw, each, shown, (r, g, b, (255.0 * alpha) as u8));
    }
}

pub fn render_tray_image(slots: &[BarSlot], stale: bool) -> Image<'static> {
    #[cfg(target_os = "macos")]
    {
        render_wide_tray_image(slots, stale)
    }
    #[cfg(not(target_os = "macos"))]
    {
        render_square_tray_image(slots, stale)
    }
}

#[cfg(target_os = "macos")]
fn render_wide_tray_image(slots: &[BarSlot], stale: bool) -> Image<'static> {
    let col_w: i32 = 28;
    let col_gap: i32 = 4;
    let n = slots.len().max(1) as i32;
    let total_w = n * col_w + (n - 1) * col_gap;
    let w = (total_w + 4) as usize;
    let h: usize = 38;
    let mut buf = vec![0u8; w * h * 4];

    let left_x = (w as i32 - total_w) / 2;
    let bar_w = 24;
    let bar_h = 8;
    let sx = 3;
    let bar_y = 27;
    let alpha_scale = if stale { 0.55f32 } else { 1.0f32 };

    for (idx, slot) in slots.iter().enumerate() {
        let cx = left_x + idx as i32 * (col_w + col_gap);
        let bx = cx + (col_w - bar_w) / 2;
        let dx = cx + (col_w - 5 * sx) / 2;

        let (sign, col) = slot_look(slot);
        draw_meter(&mut buf, w, h, bx, bar_y, bar_w, bar_h, slot, alpha_scale);
        draw_glyph(&mut buf, w, h, dx, 2, sx, sign, col, alpha_scale);
    }

    Image::new_owned(buf, w as u32, h as u32)
}

#[cfg(not(target_os = "macos"))]
fn fill_rounded_rect(buf: &mut [u8], w: usize, h: usize, x0: i32, y0: i32, rw: i32, rh: i32, rad: f32, col: (u8, u8, u8, u8)) {
    for y in y0..(y0 + rh) {
        let fy = y as f32 + 0.5;
        let cy = if fy < y0 as f32 + rad {
            (y0 as f32 + rad) - fy
        } else if fy > (y0 + rh) as f32 - rad {
            fy - ((y0 + rh) as f32 - rad)
        } else {
            0.0
        };
        for x in x0..(x0 + rw) {
            let fx = x as f32 + 0.5;
            let cx = if fx < x0 as f32 + rad {
                (x0 as f32 + rad) - fx
            } else if fx > (x0 + rw) as f32 - rad {
                fx - ((x0 + rw) as f32 - rad)
            } else {
                0.0
            };
            let dist = (cx * cx + cy * cy).sqrt();
            if dist <= rad - 0.5 {
                blend(buf, w, h, x, y, col.0, col.1, col.2, col.3);
            } else if dist < rad + 0.5 {
                let cov = (rad + 0.5 - dist).clamp(0.0, 1.0);
                blend(buf, w, h, x, y, col.0, col.1, col.2, (col.3 as f32 * cov) as u8);
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
fn render_square_tray_image(slots: &[BarSlot], stale: bool) -> Image<'static> {
    let w: usize = 32;
    let h: usize = 32;
    let mut buf = vec![0u8; w * h * 4];
    let alpha_scale = if stale { 0.55f32 } else { 1.0f32 };

    // Rounded dark HUD tile background for crisp visibility on both light & dark taskbars
    fill_rounded_rect(&mut buf, w, h, 1, 1, 30, 30, 6.0, (24, 24, 28, (235.0 * alpha_scale) as u8));

    let visible: Vec<&BarSlot> = slots.iter().take(3).collect();
    if visible.len() == 1 {
        let slot = visible[0];
        let (sign, col) = slot_look(slot);
        let sx = 2;
        let dx = (w as i32 - 5 * sx) / 2;
        draw_glyph(&mut buf, w, h, dx, 4, sx, sign, col, alpha_scale);
        let bx = 4;
        let bw = 24;
        let bh = 6;
        let by = 22;
        draw_meter(&mut buf, w, h, bx, by, bw, bh, slot, alpha_scale);
    } else {
        let count = visible.len().max(1);
        let (bh, gap, start_y) = if count == 2 { (8, 5, 6) } else { (6, 3, 4) };
        let bx = 4;
        let bw = 24;
        for (idx, slot) in visible.iter().enumerate() {
            let by = start_y + idx as i32 * (bh + gap);
            draw_meter(&mut buf, w, h, bx, by, bw, bh, slot, alpha_scale);
            if let ('X', col) = slot_look(slot) {
                draw_glyph(&mut buf, w, h, (w as i32 - 5) / 2, by + (bh - 7) / 2, 1, 'X', col, alpha_scale);
            }
        }
    }

    Image::new_owned(buf, w as u32, h as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    const BRAND: (u8, u8, u8) = (217, 119, 87);

    fn slot(shares: &[f64], usable: bool, usable_count: usize) -> BarSlot {
        BarSlot { shares: shares.to_vec(), usable, needs_reauth: false, usable_count, brand_rgb: BRAND }
    }

    /// A row of one slot's meter, 24 columns wide, as the wide icon draws it: from line 1 of 10.
    fn row(shares: &[f64], line: usize) -> Vec<(u8, u8, u8, u8)> {
        let mut buf = vec![0u8; 24 * 10 * 4];
        draw_meter(&mut buf, 24, 10, 0, 1, 24, 8, &slot(shares, true, 1), 1.0);
        buf[line * 24 * 4..(line + 1) * 24 * 4].chunks(4).map(|p| (p[0], p[1], p[2], p[3])).collect()
    }

    #[test]
    fn meter_grows_with_use_and_an_unknown_one_is_empty() {
        let filled = |used: f64| row(&[used], 5).iter().zip(row(&[], 5)).filter(|(a, b)| *a != b).count();
        assert_eq!([0.0, 1.0, 50.0, 80.0, 100.0].map(filled), [0, 2, 12, 19, 24]);
        assert_eq!(row(&[], 5), row(&[0.0], 5));
    }

    #[test]
    fn two_windows_have_a_meter_each_and_nothing_between_them() {
        let filled = |line: usize| row(&[50.0, 25.0], line).iter().zip(row(&[0.0, 0.0], line)).filter(|(a, b)| *a != b).count();
        assert_eq!([2, 8].map(filled), [12, 6]);
        assert!(row(&[50.0, 25.0], 4).iter().chain(&row(&[50.0, 25.0], 5)).all(|p| p.3 == 0));
    }

    #[test]
    fn a_slot_has_the_providers_colour_and_is_grey_when_used_up_in_either_window() {
        assert_eq!([97.0, 99.4, 99.5].map(|p| slot_look(&slot(&[p], true, 1))), [('1', BRAND), ('1', BRAND), ('1', MUTED)]);
        assert_eq!([[100.0, 25.0], [8.0, 100.0]].map(|p| slot_look(&slot(&p, true, 12))), [('+', MUTED), ('+', MUTED)]);
        assert_eq!([1, 0].map(|usable| slot_look(&slot(&[5.0], false, usable))), [('1', MUTED), ('0', MUTED)]);
    }

    /// On a fresh Mac the icon is grey zeros over empty meters. Faded, they were hardly seen on a coloured menu bar.
    #[test]
    fn an_empty_slot_is_drawn_in_full_grey_and_only_an_outdated_one_is_faded() {
        let full = |stale| render_tray_image(&[slot(&[], true, 0)], stale).rgba().chunks(4).filter(|p| **p == [MUTED.0, MUTED.1, MUTED.2, 255]).count();
        assert!(full(false) > 0);
        assert_eq!(full(true), 0);
    }

    #[test]
    fn a_lost_sign_in_is_a_red_x_over_an_empty_meter_and_nothing_else_is_red() {
        let lost = |usable_count| BarSlot { needs_reauth: true, ..slot(&[100.0], false, usable_count) };
        assert_eq!([0, 1].map(|usable| slot_look(&lost(usable))), [('X', RED), ('1', MUTED)]);
        let solid = |slot: BarSlot, colour| render_tray_image(&[slot], false).rgba().chunks(4).filter(|p| p[3] == 255 && (p[0], p[1], p[2]) == colour).count();
        assert!(solid(lost(0), RED) > 0 && solid(lost(0), MUTED) == 0);
        assert_eq!([solid(lost(1), RED), solid(slot(&[100.0], false, 0), RED)], [0, 0]);
    }
}
