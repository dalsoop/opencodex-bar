use crate::hub::WARN_PERCENT;
use tauri::image::Image;

/// Green, and amber near the limit: opencodex's colours for a used share. The digit keeps the
/// provider's colour, which tells the slots apart; without digits the meter keeps it until amber.
const METER_OK: (u8, u8, u8) = (52, 211, 153);
const METER_WARN: (u8, u8, u8) = (251, 191, 36);
const MUTED: (u8, u8, u8) = (142, 142, 147);
const BAD: (u8, u8, u8) = (248, 113, 113);

pub struct BarSlot {
    pub used_percent: Option<f64>,
    /// The active account must sign in again, or its requests are refused.
    pub blocked: bool,
    /// No account of the provider can go on.
    pub all_out: bool,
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

/// One slot's meter: how much of the active account's quota is used, or all of it when that account cannot go on.
#[allow(clippy::too_many_arguments)]
fn draw_meter(buf: &mut [u8], w: usize, h: usize, x: i32, y: i32, mw: i32, mh: i32, slot: &BarSlot, ok: (u8, u8, u8), alpha: f32) {
    fill_pill(buf, w, h, x, y, mw, mh, mw, (MUTED.0, MUTED.1, MUTED.2, 105));
    let Some(used) = (if slot.blocked { Some(100.0) } else { slot.used_percent }) else {
        return;
    };
    let (r, g, b) = if used.round() >= WARN_PERCENT { METER_WARN } else { ok };
    // A little use still shows; none stays empty.
    let shown = if used <= 0.0 { 0 } else { ((mw as f64 * used / 100.0).round() as i32).max(2) };
    fill_pill(buf, w, h, x, y, mw, mh, shown, (r, g, b, (255.0 * alpha) as u8));
}

/// The digit counts the usable accounts.
fn digit_rgb(slot: &BarSlot) -> (u8, u8, u8) {
    match slot.usable_count {
        0 if slot.all_out => BAD,
        0 => MUTED,
        _ => slot.brand_rgb,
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
    let sy = 3;
    let digit_y = 2;
    let bar_y = 27;
    let alpha_scale = if stale { 0.55f32 } else { 1.0f32 };

    for (idx, slot) in slots.iter().enumerate() {
        let cx = left_x + idx as i32 * (col_w + col_gap);
        let bx = cx + (col_w - bar_w) / 2;
        let dx = cx + (col_w - 5 * sx) / 2;

        draw_meter(&mut buf, w, h, bx, bar_y, bar_w, bar_h, slot, METER_OK, alpha_scale);
        let (r, g, b) = digit_rgb(slot);
        let dcol = (r, g, b, (255.0 * alpha_scale) as u8);

        let ch = if slot.usable_count <= 9 {
            char::from_digit(slot.usable_count as u32, 10).unwrap_or('0')
        } else {
            '+'
        };
        let glyph = digit_glyph(ch);
        for (dy, row) in glyph.iter().enumerate() {
            for (gx, byte) in row.bytes().enumerate() {
                if byte == b'1' {
                    for py in 0..sy {
                        for px in 0..sx {
                            blend(
                                &mut buf,
                                w,
                                h,
                                dx + gx as i32 * sx + px,
                                digit_y + dy as i32 * sy + py,
                                dcol.0,
                                dcol.1,
                                dcol.2,
                                dcol.3,
                            );
                        }
                    }
                }
            }
        }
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
        let (r, g, b) = digit_rgb(slot);
        let col = (r, g, b, (255.0 * alpha_scale) as u8);
        let ch = if slot.usable_count <= 9 {
            char::from_digit(slot.usable_count as u32, 10).unwrap_or('0')
        } else {
            '+'
        };
        let glyph = digit_glyph(ch);
        let sx = 2;
        let sy = 2;
        let dx = (w as i32 - 5 * sx) / 2;
        let dy0 = 4;
        for (dy, row) in glyph.iter().enumerate() {
            for (gx, byte) in row.bytes().enumerate() {
                if byte == b'1' {
                    for py in 0..sy {
                        for px in 0..sx {
                            blend(&mut buf, w, h, dx + gx as i32 * sx + px, dy0 + dy as i32 * sy + py, col.0, col.1, col.2, col.3);
                        }
                    }
                }
            }
        }
        let bx = 4;
        let bw = 24;
        let bh = 6;
        let by = 22;
        draw_meter(&mut buf, w, h, bx, by, bw, bh, slot, METER_OK, alpha_scale);
    } else {
        let count = visible.len().max(1);
        let (bh, gap, start_y) = if count == 2 { (8, 5, 6) } else { (6, 3, 4) };
        let bx = 4;
        let bw = 24;
        for (idx, slot) in visible.iter().enumerate() {
            let by = start_y + idx as i32 * (bh + gap);
            draw_meter(&mut buf, w, h, bx, by, bw, bh, slot, slot.brand_rgb, alpha_scale);
        }
    }

    Image::new_owned(buf, w as u32, h as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The middle row of one slot's meter, 24 columns wide.
    fn row(used_percent: Option<f64>, blocked: bool) -> Vec<(u8, u8, u8)> {
        let slot = BarSlot { used_percent, blocked, all_out: false, usable_count: 1, brand_rgb: (217, 119, 87) };
        let mut buf = vec![0u8; 24 * 8 * 4];
        draw_meter(&mut buf, 24, 8, 0, 0, 24, 8, &slot, METER_OK, 1.0);
        buf[4 * 24 * 4..5 * 24 * 4].chunks(4).map(|p| (p[0], p[1], p[2])).collect()
    }

    /// Columns that differ from an empty meter.
    fn filled(used: f64) -> usize {
        row(Some(used), false).iter().zip(row(None, false)).filter(|(a, b)| *a != b).count()
    }

    #[test]
    fn meter_grows_with_use_and_turns_amber_where_opencodex_does() {
        assert_eq!([0.0, 1.0, 50.0, 80.0, 100.0].map(filled), [0, 2, 12, 19, 24]);
        assert_eq!(row(Some(79.4), false)[4], METER_OK);
        assert_eq!(row(Some(79.5), false)[4], METER_WARN);
    }

    #[test]
    fn unknown_use_is_an_empty_meter_and_a_lost_sign_in_a_full_one() {
        assert_eq!(row(None, false), row(Some(0.0), false));
        assert_eq!(row(Some(5.0), true), row(Some(100.0), false));
    }
}
