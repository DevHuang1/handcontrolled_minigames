//! Dependency-free WebAssembly port of the Wand Duel glyph recognizer.
//!
//! The TypeScript implementation remains the source of truth and fallback.
//! This module only exports a flat C ABI so the worker can instantiate it
//! without wasm-bindgen or any npm/runtime dependency.
//!
//!   const ptr = glyph_input_ptr();
//!   write len*2 f32 x/y pairs at ptr
//!   glyph_init();
//!   const glyph = glyph_recognize(len); // 0..5, or -1
//!   const score = glyph_last_score();

use std::f32::consts::PI;
use std::sync::OnceLock;

const RESAMPLE_POINTS: usize = 64;
const MIN_POINTS: usize = 8;
const MIN_LENGTH: f32 = 0.09;
const CORNER_ANGLE: f32 = 0.48;
const CORNER_MERGE: usize = 3;
const MAX_INPUT_POINTS: usize = 1024;

const GLYPH_CIRCLE: usize = 0;
const GLYPH_TRIANGLE: usize = 1;
const GLYPH_SQUARE: usize = 2;
const GLYPH_ZIGZAG: usize = 3;
const GLYPH_INFINITY: usize = 4;
const GLYPH_SPIRAL: usize = 5;

#[derive(Clone, Copy, Default)]
struct Point {
    x: f32,
    y: f32,
}

impl Point {
    fn new(x: f32, y: f32) -> Self {
        Self { x, y }
    }
}

fn distance(a: Point, b: Point) -> f32 {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    (dx * dx + dy * dy).sqrt()
}

fn path_length(points: &[Point]) -> f32 {
    let mut total = 0.0;
    for index in 1..points.len() {
        total += distance(points[index - 1], points[index]);
    }
    total
}

fn resample(points: &[Point], count: usize) -> Vec<Point> {
    if points.is_empty() || count == 0 {
        return Vec::new();
    }
    let length = path_length(points);
    if length == 0.0 {
        return points.iter().take(count).copied().collect();
    }
    let step = length / (count.saturating_sub(1)) as f32;
    let mut result = Vec::with_capacity(count);
    result.push(points[0]);
    let mut previous = points[0];
    let mut index = 1;
    let mut travelled = 0.0;

    while index < points.len() && result.len() < count {
        let next = points[index];
        let segment = distance(previous, next);
        if segment > 1e-9 && travelled + segment >= step {
            let t = (step - travelled) / segment;
            let point = Point::new(
                previous.x + (next.x - previous.x) * t,
                previous.y + (next.y - previous.y) * t,
            );
            result.push(point);
            previous = point;
            travelled = 0.0;
        } else {
            travelled += segment;
            previous = next;
            index += 1;
        }
    }
    while result.len() < count {
        if let Some(last) = points.last() {
            result.push(*last);
        } else {
            break;
        }
    }
    result
}

fn smooth(points: &[Point]) -> Vec<Point> {
    let mut out = Vec::with_capacity(points.len());
    for index in 0..points.len() {
        let before = points[index.saturating_sub(1)];
        let after = points[(index + 1).min(points.len().saturating_sub(1))];
        let point = points[index];
        out.push(Point::new(
            (before.x + point.x * 2.0 + after.x) / 4.0,
            (before.y + point.y * 2.0 + after.y) / 4.0,
        ));
    }
    out
}

fn normalize_points(points: &[Point]) -> Vec<Point> {
    if points.is_empty() {
        return Vec::new();
    }
    let mut cx = 0.0;
    let mut cy = 0.0;
    for point in points {
        cx += point.x;
        cy += point.y;
    }
    let inv = 1.0 / points.len() as f32;
    cx *= inv;
    cy *= inv;

    let mut rms = 0.0;
    for point in points {
        let dx = point.x - cx;
        let dy = point.y - cy;
        rms += dx * dx + dy * dy;
    }
    let scale = (rms * inv).sqrt();
    let scale = if scale == 0.0 { 1.0 } else { scale };
    points
        .iter()
        .map(|point| Point::new((point.x - cx) / scale, (point.y - cy) / scale))
        .collect()
}

fn make_polyline_template(vertices: &[Point]) -> Vec<Point> {
    let mut dense = Vec::new();
    for index in 0..vertices.len().saturating_sub(1) {
        let a = vertices[index];
        let b = vertices[index + 1];
        for sample in 0..16 {
            let t = sample as f32 / 16.0;
            dense.push(Point::new(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t));
        }
    }
    if let Some(last) = vertices.last() {
        dense.push(*last);
    }
    normalize_points(&resample(&dense, RESAMPLE_POINTS))
}

fn make_rounded_polyline_template(vertices: &[Point], roundness: f32) -> Vec<Point> {
    let n = vertices.len();
    if n == 0 {
        return Vec::new();
    }
    let mut corners = Vec::with_capacity(n);
    for index in 0..n {
        let curr = vertices[index];
        let prev = vertices[(index + n - 1) % n];
        let next = vertices[(index + 1) % n];
        let prev_len = distance(prev, curr).max(1e-6);
        let next_len = distance(curr, next).max(1e-6);
        let trim = prev_len.min(next_len) * roundness * 0.5;
        let start = Point::new(
            curr.x + ((prev.x - curr.x) / prev_len) * trim,
            curr.y + ((prev.y - curr.y) / prev_len) * trim,
        );
        let end = Point::new(
            curr.x + ((next.x - curr.x) / next_len) * trim,
            curr.y + ((next.y - curr.y) / next_len) * trim,
        );
        corners.push((start, curr, end));
    }

    let mut dense = Vec::new();
    for index in 0..n {
        let (start, control, end) = corners[index];
        let previous_end = corners[(index + n - 1) % n].2;
        for sample in 0..8 {
            let t = sample as f32 / 8.0;
            dense.push(Point::new(
                previous_end.x + (start.x - previous_end.x) * t,
                previous_end.y + (start.y - previous_end.y) * t,
            ));
        }
        for sample in 0..12 {
            let t = sample as f32 / 12.0;
            let u = 1.0 - t;
            dense.push(Point::new(
                u * u * start.x + 2.0 * u * t * control.x + t * t * end.x,
                u * u * start.y + 2.0 * u * t * control.y + t * t * end.y,
            ));
        }
    }
    normalize_points(&resample(&dense, RESAMPLE_POINTS))
}

fn make_ellipse_template(x_radius: f32, y_radius: f32, samples: usize) -> Vec<Point> {
    let count = samples.max(2);
    let mut points = Vec::with_capacity(count);
    for index in 0..count {
        let angle = index as f32 / (count - 1) as f32 * PI * 2.0;
        points.push(Point::new(angle.cos() * x_radius, angle.sin() * y_radius));
    }
    normalize_points(&resample(&points, RESAMPLE_POINTS))
}

fn make_circle_arc_template(sweep: f32) -> Vec<Point> {
    let mut points = Vec::with_capacity(97);
    for index in 0..97 {
        let angle = index as f32 / 96.0 * sweep;
        points.push(Point::new(angle.cos(), angle.sin()));
    }
    normalize_points(&resample(&points, RESAMPLE_POINTS))
}

fn zero_sign(value: f32) -> f32 {
    if value > 0.0 {
        1.0
    } else if value < 0.0 {
        -1.0
    } else {
        0.0
    }
}

fn make_superellipse_template(power: f32) -> Vec<Point> {
    let mut points = Vec::with_capacity(97);
    for index in 0..97 {
        let angle = index as f32 / 96.0 * PI * 2.0;
        let c = angle.cos();
        let s = angle.sin();
        points.push(Point::new(
            zero_sign(c) * c.abs().powf(power),
            zero_sign(s) * s.abs().powf(power),
        ));
    }
    normalize_points(&resample(&points, RESAMPLE_POINTS))
}

fn make_infinity_template(x_radius: f32, y_radius: f32) -> Vec<Point> {
    let mut points = Vec::with_capacity(73);
    for index in 0..73 {
        let t = index as f32 / 72.0 * PI * 2.0;
        points.push(Point::new(
            t.sin() * x_radius,
            t.sin() * t.cos() * y_radius,
        ));
    }
    normalize_points(&resample(&points, RESAMPLE_POINTS))
}

fn make_spiral_template(turns: f32, outward: bool) -> Vec<Point> {
    let mut points = Vec::with_capacity(90);
    for index in 0..90 {
        let t = index as f32 / 89.0;
        let angle = t * PI * 2.0 * turns;
        let radius = if outward {
            0.18 + t * 0.82
        } else {
            1.0 - t * 0.82
        };
        points.push(Point::new(angle.cos() * radius, angle.sin() * radius));
    }
    normalize_points(&resample(&points, RESAMPLE_POINTS))
}

#[derive(Clone)]
struct TemplatePath {
    points: Vec<Point>,
    closed: bool,
    glyph: usize,
}

static TEMPLATES: OnceLock<Vec<TemplatePath>> = OnceLock::new();

fn templates() -> &'static Vec<TemplatePath> {
    TEMPLATES.get_or_init(build_templates)
}

fn push_path(
    paths: &mut Vec<TemplatePath>,
    glyph: usize,
    closed: bool,
    points: Vec<Point>,
) {
    paths.push(TemplatePath {
        points,
        closed,
        glyph,
    });
}

fn build_templates() -> Vec<TemplatePath> {
    let mut paths = Vec::with_capacity(24);

    let mut circle = Vec::with_capacity(65);
    for index in 0..65 {
        let angle = index as f32 / 64.0 * PI * 2.0;
        circle.push(Point::new(angle.cos(), angle.sin()));
    }
    push_path(
        &mut paths,
        GLYPH_CIRCLE,
        true,
        normalize_points(&resample(&circle, RESAMPLE_POINTS)),
    );
    push_path(
        &mut paths,
        GLYPH_CIRCLE,
        true,
        make_ellipse_template(1.5, 1.0, 97),
    );
    push_path(
        &mut paths,
        GLYPH_CIRCLE,
        false,
        make_circle_arc_template(PI * 1.5),
    );
    push_path(
        &mut paths,
        GLYPH_CIRCLE,
        false,
        make_circle_arc_template(PI * 1.7),
    );
    push_path(
        &mut paths,
        GLYPH_CIRCLE,
        false,
        make_circle_arc_template(PI * 1.85),
    );

    let triangle = [
        Point::new(0.0, -1.0),
        Point::new(-0.92, 0.72),
        Point::new(0.92, 0.72),
        Point::new(0.0, -1.0),
    ];
    push_path(
        &mut paths,
        GLYPH_TRIANGLE,
        true,
        make_polyline_template(&triangle),
    );
    push_path(
        &mut paths,
        GLYPH_TRIANGLE,
        true,
        make_rounded_polyline_template(
            &[
                Point::new(0.0, -1.0),
                Point::new(-0.92, 0.72),
                Point::new(0.92, 0.72),
            ],
            0.85,
        ),
    );
    push_path(
        &mut paths,
        GLYPH_TRIANGLE,
        true,
        make_rounded_polyline_template(
            &[
                Point::new(0.0, -1.0),
                Point::new(-1.15, 0.65),
                Point::new(1.15, 0.65),
            ],
            0.85,
        ),
    );
    push_path(
        &mut paths,
        GLYPH_TRIANGLE,
        true,
        make_rounded_polyline_template(
            &[
                Point::new(0.0, -1.0),
                Point::new(-1.3, 0.65),
                Point::new(1.3, 0.65),
            ],
            0.6,
        ),
    );

    let square = [
        Point::new(-1.0, -1.0),
        Point::new(1.0, -1.0),
        Point::new(1.0, 1.0),
        Point::new(-1.0, 1.0),
        Point::new(-1.0, -1.0),
    ];
    push_path(
        &mut paths,
        GLYPH_SQUARE,
        true,
        make_polyline_template(&square),
    );
    let rectangle = [
        Point::new(-1.3, -0.85),
        Point::new(1.3, -0.85),
        Point::new(1.3, 0.85),
        Point::new(-1.3, 0.85),
        Point::new(-1.3, -0.85),
    ];
    push_path(
        &mut paths,
        GLYPH_SQUARE,
        true,
        make_polyline_template(&rectangle),
    );
    push_path(
        &mut paths,
        GLYPH_SQUARE,
        true,
        make_superellipse_template(0.72),
    );
    push_path(
        &mut paths,
        GLYPH_SQUARE,
        true,
        make_superellipse_template(0.38),
    );

    let zigzag4 = [
        Point::new(-1.0, 0.45),
        Point::new(-0.45, -0.55),
        Point::new(0.05, 0.45),
        Point::new(0.55, -0.55),
        Point::new(1.0, 0.45),
    ];
    push_path(
        &mut paths,
        GLYPH_ZIGZAG,
        false,
        make_polyline_template(&zigzag4),
    );
    let zigzag3 = [
        Point::new(-1.0, -0.5),
        Point::new(0.4, -0.5),
        Point::new(-0.4, 0.5),
        Point::new(1.0, 0.5),
    ];
    push_path(
        &mut paths,
        GLYPH_ZIGZAG,
        false,
        make_polyline_template(&zigzag3),
    );

    push_path(
        &mut paths,
        GLYPH_INFINITY,
        true,
        make_infinity_template(1.0, 0.5),
    );
    push_path(
        &mut paths,
        GLYPH_INFINITY,
        true,
        make_infinity_template(1.0, 0.8),
    );

    for turns in [2.8, 2.2, 1.4] {
        push_path(
            &mut paths,
            GLYPH_SPIRAL,
            false,
            make_spiral_template(turns, false),
        );
        push_path(
            &mut paths,
            GLYPH_SPIRAL,
            false,
            make_spiral_template(turns, true),
        );
    }

    paths
}

fn aligned_path_distance(
    candidate: &[Point],
    template: &[Point],
    reversed: bool,
    offset: usize,
    closed: bool,
) -> f32 {
    let n = candidate.len().min(template.len());
    if n == 0 {
        return f32::INFINITY;
    }
    let len = candidate.len();
    let mut index = if closed {
        offset % len
    } else if reversed {
        n - 1
    } else {
        0
    };
    let step: isize = if reversed { -1 } else { 1 };

    let mut num = 0.0;
    let mut den = 0.0;
    for target in template.iter().take(n) {
        let point = candidate[index];
        num += point.x * target.y - point.y * target.x;
        den += point.x * target.x + point.y * target.y;
        if closed {
            index = ((index as isize + step + len as isize) % len as isize) as usize;
        } else {
            index = (index as isize + step) as usize;
        }
    }

    let angle = num.atan2(den);
    let (sin, cos) = angle.sin_cos();
    let mut total = 0.0;
    index = if closed {
        offset % len
    } else if reversed {
        n - 1
    } else {
        0
    };
    for target in template.iter().take(n) {
        let point = candidate[index];
        let x = point.x * cos - point.y * sin;
        let y = point.x * sin + point.y * cos;
        let dx = x - target.x;
        let dy = y - target.y;
        total += (dx * dx + dy * dy).sqrt();
        if closed {
            index = ((index as isize + step + len as isize) % len as isize) as usize;
        } else {
            index = (index as isize + step) as usize;
        }
    }
    total / n as f32
}

fn template_error(candidate: &[Point], glyph: usize, include_open_arcs: bool) -> f32 {
    let mut best = f32::INFINITY;
    for template in templates().iter().filter(|entry| entry.glyph == glyph) {
        if glyph == GLYPH_CIRCLE && !template.closed && !include_open_arcs {
            continue;
        }
        if template.closed {
            for offset in 0..candidate.len() {
                let forward =
                    aligned_path_distance(candidate, &template.points, false, offset, true);
                if forward < best {
                    best = forward;
                }
                let reversed =
                    aligned_path_distance(candidate, &template.points, true, offset, true);
                if reversed < best {
                    best = reversed;
                }
            }
        } else {
            let forward =
                aligned_path_distance(candidate, &template.points, false, 0, false);
            if forward < best {
                best = forward;
            }
            let reversed =
                aligned_path_distance(candidate, &template.points, true, 0, false);
            if reversed < best {
                best = reversed;
            }
        }
    }
    best
}

struct Features {
    closedness: f32,
    corners: usize,
    total_turn: f32,
    signed_turn: f32,
    sign_changes: usize,
    aspect_ratio: f32,
    radial_variation: f32,
    turn_concentration: f32,
    curvature_sign_changes: usize,
    normalized_points: Vec<Point>,
}

fn glyph_features(raw: &[Point]) -> Option<Features> {
    let mut cleaned: Vec<Point> = Vec::with_capacity(raw.len());
    for point in raw {
        if cleaned
            .last()
            .map(|previous| distance(*previous, *point) > 1e-6)
            .unwrap_or(true)
        {
            cleaned.push(*point);
        }
    }
    if cleaned.len() < MIN_POINTS {
        return None;
    }
    let length = path_length(&cleaned);
    if length < MIN_LENGTH {
        return None;
    }

    let points = smooth(&smooth(&resample(&cleaned, RESAMPLE_POINTS)));
    let closedness = distance(points[0], points[points.len() - 1]) / length;

    let mut min_x = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    let mut min_y = f32::INFINITY;
    let mut max_y = f32::NEG_INFINITY;
    for point in &points {
        min_x = min_x.min(point.x);
        max_x = max_x.max(point.x);
        min_y = min_y.min(point.y);
        max_y = max_y.max(point.y);
    }
    let width = (max_x - min_x).max(1e-5);
    let height = (max_y - min_y).max(1e-5);
    let aspect_ratio = (width / height).max(height / width);

    let is_closed = closedness < 0.35;
    let loop_len = if is_closed {
        points.len().saturating_sub(1)
    } else {
        points.len()
    };
    let mut angles = Vec::with_capacity(loop_len);
    let first = if is_closed { 0 } else { 1 };
    let last = if is_closed {
        loop_len
    } else {
        loop_len.saturating_sub(1)
    };
    for index in first..last {
        let previous = if is_closed {
            points[(index + loop_len - 1) % loop_len]
        } else {
            points[index - 1]
        };
        let current = points[index];
        let next = if is_closed {
            points[(index + 1) % loop_len]
        } else {
            points[index + 1]
        };
        let ax = current.x - previous.x;
        let ay = current.y - previous.y;
        let bx = next.x - current.x;
        let by = next.y - current.y;
        angles.push((ax * by - ay * bx).atan2(ax * bx + ay * by));
    }

    let mut corner_angles: Vec<f32> = Vec::new();
    let mut corner_index: isize = -(CORNER_MERGE as isize) - 1;
    let mut total_turn = 0.0;
    let mut signed_turn = 0.0;
    for (index, angle) in angles.iter().enumerate() {
        total_turn += angle.abs();
        signed_turn += angle;
        if angle.abs() > CORNER_ANGLE {
            if index as isize - corner_index > CORNER_MERGE as isize {
                corner_angles.push(*angle);
            } else if let Some(previous) = corner_angles.last_mut() {
                if angle.abs() > previous.abs() {
                    *previous = *angle;
                }
            }
            corner_index = index as isize;
        }
    }
    let corners = corner_angles.len();
    let mut sign_changes = 0;
    for index in 1..corner_angles.len() {
        if corner_angles[index].signum() != corner_angles[index - 1].signum() {
            sign_changes += 1;
        }
    }

    let mut curvature_sign_changes = 0;
    let mut previous_sign = 0.0;
    for angle in &angles {
        if angle.abs() < 0.1 {
            continue;
        }
        let sign = angle.signum();
        if previous_sign != 0.0 && sign != previous_sign {
            curvature_sign_changes += 1;
        }
        previous_sign = sign;
    }

    let normalized_points = normalize_points(&points);
    let mut radii = Vec::with_capacity(normalized_points.len());
    for point in &normalized_points {
        radii.push((point.x * point.x + point.y * point.y).sqrt());
    }
    let mean_radius = radii.iter().sum::<f32>() / radii.len().max(1) as f32;
    let radial_variation = if mean_radius.abs() < 1e-6 {
        0.0
    } else {
        let variance = radii
            .iter()
            .map(|radius| (radius - mean_radius).powi(2))
            .sum::<f32>()
            / radii.len().max(1) as f32;
        variance.sqrt() / mean_radius
    };

    let mut abs_angles: Vec<f32> = angles.iter().map(|angle| angle.abs()).collect();
    abs_angles.sort_by(|a, b| b.partial_cmp(a).unwrap_or(std::cmp::Ordering::Equal));
    let sharpest: f32 = abs_angles.iter().take(4).sum();
    let turn_concentration = if total_turn > 1e-6 {
        (sharpest / total_turn).min(1.0)
    } else {
        0.0
    };

    Some(Features {
        closedness,
        corners,
        total_turn,
        signed_turn,
        sign_changes,
        aspect_ratio,
        radial_variation,
        turn_concentration,
        curvature_sign_changes,
        normalized_points,
    })
}

#[derive(Clone, Copy)]
struct Classified {
    glyph: usize,
    raw_error: f32,
}

fn classify(features: &Features) -> Option<Classified> {
    if features.total_turn < 1.2 || features.aspect_ratio > 12.0 {
        return None;
    }

    let allow_arcs =
        features.closedness >= 0.2 && features.turn_concentration < 0.45;
    let errors = [
        template_error(&features.normalized_points, GLYPH_CIRCLE, allow_arcs),
        template_error(&features.normalized_points, GLYPH_TRIANGLE, true),
        template_error(&features.normalized_points, GLYPH_SQUARE, true),
        template_error(&features.normalized_points, GLYPH_ZIGZAG, true),
        template_error(&features.normalized_points, GLYPH_INFINITY, true),
        template_error(&features.normalized_points, GLYPH_SPIRAL, true),
    ];

    let mut options: Vec<Classified> = Vec::with_capacity(3);

    if features.signed_turn.abs() >= 6.6
        && features.total_turn >= 7.2
        && errors[GLYPH_SPIRAL] < 0.8
    {
        options.push(Classified {
            glyph: GLYPH_SPIRAL,
            raw_error: errors[GLYPH_SPIRAL],
        });
    }

    if features.closedness < 0.5
        && features.total_turn >= 6.4
        && features.signed_turn.abs()
            <= (3.2_f32).max(features.total_turn * 0.6)
        && errors[GLYPH_INFINITY] < 0.62
    {
        options.push(Classified {
            glyph: GLYPH_INFINITY,
            raw_error: errors[GLYPH_INFINITY],
        });
    }

    if features.signed_turn.abs() < 7.0
        && features.closedness < 0.62
        && features.total_turn >= 3.6
        && features.aspect_ratio < 6.0
    {
        let round_penalty = if features.turn_concentration < 0.13 {
            0.1
        } else {
            0.0
        };
        let radial_penalty = if features.radial_variation < 0.15 {
            0.1
        } else {
            0.0
        };
        let mut family = [
            (GLYPH_CIRCLE, errors[GLYPH_CIRCLE]),
            (
                GLYPH_TRIANGLE,
                errors[GLYPH_TRIANGLE] + round_penalty + radial_penalty,
            ),
            (GLYPH_SQUARE, errors[GLYPH_SQUARE] + round_penalty),
        ];
        family.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
        let (glyph, _) = family[0];
        let error = errors[glyph];
        if error < 0.42 {
            options.push(Classified {
                glyph,
                raw_error: error,
            });
        }
    }

    if features.total_turn >= 1.7
        && (features.sign_changes >= 1 || features.curvature_sign_changes >= 1)
        && (features.corners >= 2 || features.turn_concentration >= 0.2)
        && errors[GLYPH_ZIGZAG] < 0.55
    {
        options.push(Classified {
            glyph: GLYPH_ZIGZAG,
            raw_error: errors[GLYPH_ZIGZAG],
        });
    }

    options.sort_by(|a, b| {
        a.raw_error
            .partial_cmp(&b.raw_error)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    options.first().copied()
}

fn recognize(raw: &[Point]) -> Option<(usize, f32)> {
    if raw.len() < MIN_POINTS {
        return None;
    }
    let dense = resample(raw, 96);
    let trims: [(f32, f32, f32); 6] = [
        (0.0, 0.0, 0.0),
        (0.0, 0.08, 0.008),
        (0.0, 0.16, 0.016),
        (0.08, 0.0, 0.008),
        (0.12, 0.0, 0.012),
        (0.08, 0.08, 0.016),
    ];

    let mut best: Option<(usize, f32, f32)> = None;
    for (start_fraction, end_fraction, cost) in trims {
        let start = (start_fraction * 96.0).round() as usize;
        let end = 96 - (end_fraction * 96.0).round() as usize;
        if end <= start || end - start < MIN_POINTS {
            continue;
        }
        let features = match glyph_features(&dense[start..end]) {
            Some(features) => features,
            None => continue,
        };
        let classified = match classify(&features) {
            Some(classified) => classified,
            None => continue,
        };
        let total_cost = classified.raw_error + cost;
        if best
            .map(|(_, _, best_cost)| total_cost < best_cost)
            .unwrap_or(true)
        {
            best = Some((classified.glyph, classified.raw_error, total_cost));
        }
        if cost == 0.0 && classified.raw_error < 0.09 {
            break;
        }
    }

    best.map(|(glyph, error, _)| (glyph, (1.0 - error).clamp(0.55, 1.0)))
}

static mut INPUT: [f32; MAX_INPUT_POINTS * 2] = [0.0; MAX_INPUT_POINTS * 2];
static mut LAST_SCORE: f32 = 0.0;

#[no_mangle]
pub extern "C" fn glyph_input_ptr() -> *mut f32 {
    std::ptr::addr_of_mut!(INPUT).cast::<f32>()
}

#[no_mangle]
pub extern "C" fn glyph_init() {
    let _ = templates();
}

#[no_mangle]
pub extern "C" fn glyph_recognize(len: u32) -> i32 {
    let count = (len as usize).min(MAX_INPUT_POINTS);
    if count < MIN_POINTS {
        unsafe {
            LAST_SCORE = 0.0;
        }
        return -1;
    }
    let raw = unsafe {
        let values =
            std::slice::from_raw_parts(std::ptr::addr_of!(INPUT).cast::<f32>(), count * 2);
        let mut points = Vec::with_capacity(count);
        for index in 0..count {
            points.push(Point::new(values[index * 2], values[index * 2 + 1]));
        }
        points
    };
    match recognize(&raw) {
        Some((glyph, score)) => {
            unsafe {
                LAST_SCORE = score;
            }
            glyph as i32
        }
        None => {
            unsafe {
                LAST_SCORE = 0.0;
            }
            -1
        }
    }
}

#[no_mangle]
pub extern "C" fn glyph_last_score() -> f32 {
    unsafe { LAST_SCORE }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(from: Point, to: Point, steps: usize) -> Vec<Point> {
        (0..steps)
            .map(|index| {
                let t = index as f32 / (steps.saturating_sub(1).max(1)) as f32;
                Point::new(
                    from.x + (to.x - from.x) * t,
                    from.y + (to.y - from.y) * t,
                )
            })
            .collect()
    }

    fn polyline(vertices: &[Point], steps: usize) -> Vec<Point> {
        let mut result = Vec::new();
        for index in 0..vertices.len().saturating_sub(1) {
            let edge = line(vertices[index], vertices[index + 1], steps);
            if index == 0 {
                result.extend(edge);
            } else {
                result.extend(edge.into_iter().skip(1));
            }
        }
        result
    }

    fn closed(vertices: &[Point], steps: usize) -> Vec<Point> {
        let mut with_start = vertices.to_vec();
        with_start.push(vertices[0]);
        polyline(&with_start, steps)
    }

    fn circle(arc: f32, steps: usize) -> Vec<Point> {
        (0..steps)
            .map(|index| {
                let angle = index as f32 / (steps.saturating_sub(1).max(1)) as f32 * arc;
                Point::new(0.5 + angle.cos() * 0.34, 0.5 + angle.sin() * 0.34)
            })
            .collect()
    }

    fn smooth_path(points: &[Point], radius: usize) -> Vec<Point> {
        (0..points.len())
            .map(|index| {
                let mut x = 0.0;
                let mut y = 0.0;
                let mut count = 0;
                for offset in 0..=radius * 2 {
                    let at = (index + offset).saturating_sub(radius).min(points.len() - 1);
                    x += points[at].x;
                    y += points[at].y;
                    count += 1;
                }
                Point::new(x / count as f32, y / count as f32)
            })
            .collect()
    }

    fn spiral(turns: f32, outward: bool) -> Vec<Point> {
        (0..100)
            .map(|index| {
                let t = index as f32 / 99.0;
                let angle = t * PI * 2.0 * turns;
                let radius = if outward {
                    0.05 + t * 0.34
                } else {
                    0.38 * (1.0 - t * 0.82)
                };
                Point::new(0.5 + angle.cos() * radius, 0.5 + angle.sin() * radius)
            })
            .collect()
    }

    fn glyph(points: &[Point]) -> Option<usize> {
        recognize(points).map(|(glyph, _)| glyph)
    }

    #[test]
    fn recognizes_clean_glyphs() {
        assert_eq!(glyph(&circle(PI * 2.0, 90)), Some(GLYPH_CIRCLE));
        let triangle = closed(
            &[
                Point::new(0.5, 0.12),
                Point::new(0.14, 0.86),
                Point::new(0.86, 0.86),
            ],
            24,
        );
        assert_eq!(glyph(&triangle), Some(GLYPH_TRIANGLE));
        let square = closed(
            &[
                Point::new(0.2, 0.2),
                Point::new(0.8, 0.2),
                Point::new(0.8, 0.8),
                Point::new(0.2, 0.8),
            ],
            20,
        );
        assert_eq!(glyph(&square), Some(GLYPH_SQUARE));
        let zigzag = polyline(
            &[
                Point::new(0.08, 0.55),
                Point::new(0.28, 0.14),
                Point::new(0.48, 0.55),
                Point::new(0.68, 0.14),
                Point::new(0.92, 0.55),
            ],
            22,
        );
        assert_eq!(glyph(&zigzag), Some(GLYPH_ZIGZAG));
        let infinity: Vec<Point> = (0..84)
            .map(|index| {
                let t = index as f32 / 83.0 * PI * 2.0;
                Point::new(
                    0.5 + t.sin() * 0.36,
                    0.5 + t.sin() * t.cos() * 0.34,
                )
            })
            .collect();
        assert_eq!(glyph(&infinity), Some(GLYPH_INFINITY));
        assert_eq!(glyph(&spiral(2.2, false)), Some(GLYPH_SPIRAL));
    }

    #[test]
    fn recognizes_imperfect_glyphs() {
        assert_eq!(glyph(&circle(PI * 1.5, 90)), Some(GLYPH_CIRCLE));
        assert_eq!(glyph(&circle(PI * 1.62, 90)), Some(GLYPH_CIRCLE));
        assert_eq!(glyph(&spiral(2.2, true)), Some(GLYPH_SPIRAL));
        assert_eq!(glyph(&spiral(1.4, false)), Some(GLYPH_SPIRAL));

        let triangle = closed(
            &[
                Point::new(0.5, 0.12),
                Point::new(0.14, 0.86),
                Point::new(0.86, 0.86),
            ],
            24,
        );
        assert_eq!(glyph(&smooth_path(&triangle, 10)), Some(GLYPH_TRIANGLE));
        let square = closed(
            &[
                Point::new(0.2, 0.2),
                Point::new(0.8, 0.2),
                Point::new(0.8, 0.8),
                Point::new(0.2, 0.8),
            ],
            20,
        );
        assert_eq!(glyph(&smooth_path(&square, 8)), Some(GLYPH_SQUARE));
        let zigzag = polyline(
            &[
                Point::new(0.08, 0.55),
                Point::new(0.28, 0.14),
                Point::new(0.48, 0.55),
                Point::new(0.68, 0.14),
                Point::new(0.92, 0.55),
            ],
            22,
        );
        assert_eq!(glyph(&smooth_path(&zigzag, 8)), Some(GLYPH_ZIGZAG));

        let open_triangle = polyline(
            &[
                Point::new(0.5, 0.12),
                Point::new(0.14, 0.86),
                Point::new(0.86, 0.86),
                Point::new(0.72, 0.81),
            ],
            24,
        );
        assert_eq!(glyph(&open_triangle), Some(GLYPH_TRIANGLE));

        let tailed_circle = {
            let mut points = circle(PI * 1.9, 80);
            points.extend(line(Point::new(0.83, 0.48), Point::new(0.96, 0.56), 8));
            points
        };
        assert_eq!(glyph(&tailed_circle), Some(GLYPH_CIRCLE));
    }

    #[test]
    fn rejects_lines_and_incomplete_shapes() {
        assert_eq!(glyph(&line(Point::new(0.1, 0.5), Point::new(0.9, 0.5), 30)), None);
        let v = polyline(
            &[
                Point::new(0.1, 0.2),
                Point::new(0.5, 0.85),
                Point::new(0.9, 0.2),
            ],
            22,
        );
        assert_eq!(glyph(&v), None);
        let u = polyline(
            &[
                Point::new(0.15, 0.15),
                Point::new(0.15, 0.8),
                Point::new(0.85, 0.8),
                Point::new(0.85, 0.15),
            ],
            22,
        );
        assert_eq!(glyph(&u), None);
    }
}

