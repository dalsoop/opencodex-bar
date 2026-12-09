use tauri::image::Image;

pub struct BarSlot {
    pub remaining_pct: Option<i32>,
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

fn fill_pill(buf: &mut [u8], w: usize, h: usize, x0: i32, y0: i32, pw: i32, ph: i32, col: (u8, u8, u8, u8)) {
    if pw <= 0 || ph <= 0 {
        return;
    }
    let rad = ph as f32 / 2.0;
    for y in y0..(y0 + ph) {
        let cy = (y as f32 + 0.5) - (y0 as f32 + rad);
        for x in x0..(x0 + pw) {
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

pub fn render_tray_image(slots: &[BarSlot], stale: bool) -> Image<'static> {
    let col_w: i32 = 38;
    let col_gap: i32 = 6;
    let n = slots.len().max(1) as i32;
    let total_w = n * col_w + (n - 1) * col_gap;
    let w = (total_w + 6) as usize;
    let h: usize = 38;
    let mut buf = vec![0u8; w * h * 4];

    let left_x = (w as i32 - total_w) / 2;
    let bar_w = 34;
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

        fill_pill(&mut buf, w, h, bx, bar_y, bar_w, bar_h, (142, 142, 147, 105));

        let (br, bg, bb) = slot.brand_rgb;
        let dcol = if slot.needs_reauth && slot.usable_count == 0 {
            fill_pill(&mut buf, w, h, bx, bar_y, bar_w, bar_h, (255, 59, 48, (235.0 * alpha_scale) as u8));
            (255, 59, 48, (245.0 * alpha_scale) as u8)
        } else if slot.usable_count == 0 || matches!(slot.remaining_pct, Some(p) if p <= 0) {
            (142, 142, 147, (200.0 * alpha_scale) as u8)
        } else {
            let pct = slot.remaining_pct.unwrap_or(100);
            if pct > 0 {
                let fw = ((bar_w as f32 * (pct as f32 / 100.0)).round() as i32).max(bar_h);
                fill_pill(&mut buf, w, h, bx, bar_y, fw, bar_h, (br, bg, bb, (255.0 * alpha_scale) as u8));
            }
            (br, bg, bb, (255.0 * alpha_scale) as u8)
        };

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
