use eframe::egui::{self, *};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    fs,
    io::{BufRead, BufReader, Write},
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
};

struct Worker {
    child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
}

impl Worker {
    fn start(assets: &Path, node: &Path) -> Result<Self, String> {
        let mut child = Command::new(node)
            .arg(assets.join("native-worker.mjs"))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .creation_flags(0x08000000) // CREATE_NO_WINDOW
            .spawn()
            .map_err(|e| format!("無法啟動幾何核心：{e}"))?;
        Ok(Self {
            input: child.stdin.take().unwrap(),
            output: BufReader::new(child.stdout.take().unwrap()),
            child,
        })
    }

    fn call<T: serde::de::DeserializeOwned>(&mut self, request: Value) -> Result<T, String> {
        serde_json::to_writer(&mut self.input, &request).map_err(|e| e.to_string())?;
        self.input.write_all(b"\n").map_err(|e| e.to_string())?;
        self.input.flush().map_err(|e| e.to_string())?;
        let mut line = String::new();
        if self
            .output
            .read_line(&mut line)
            .map_err(|e| e.to_string())?
            == 0
        {
            return Err("幾何核心已中止".into());
        }
        let reply: Value = serde_json::from_str(&line).map_err(|e| e.to_string())?;
        if let Some(error) = reply["error"].as_str() {
            return Err(error.to_owned());
        }
        serde_json::from_value(reply["ok"].clone()).map_err(|e| e.to_string())
    }
}

impl Drop for Worker {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[derive(Deserialize)]
struct Geometry {
    points: Vec<[f32; 2]>,
    triangles: Vec<[u32; 3]>,
}

impl Geometry {
    fn paint(&self, painter: &Painter, color: Color32, transform: impl Fn(f32, f32) -> Pos2) {
        let mut mesh = Mesh::default();
        for &[x, y] in &self.points {
            mesh.colored_vertex(transform(x, y), color);
        }
        mesh.indices
            .extend(self.triangles.iter().flatten().copied());
        painter.add(egui::Shape::mesh(mesh));
    }
}

#[derive(Deserialize)]
struct TextGeometry {
    height: f32,
    lines: Vec<Geometry>,
}

#[derive(Deserialize)]
struct Preview {
    project: Value,
    board: Geometry,
    front: Vec<TextGeometry>,
    back: Vec<TextGeometry>,
    anchor: [f32; 2],
}

impl Preview {
    fn layers(&self, side: &str) -> &[TextGeometry] {
        if side == "front" {
            &self.front
        } else {
            &self.back
        }
    }
}

/// Workbench palette: neutral warm-grey chrome, one ink-blue accent,
/// and a charcoal cutting mat for the canvas.
mod theme {
    use eframe::egui::Color32;
    pub const INK: Color32 = Color32::from_rgb(0x22, 0x22, 0x22);
    pub const MUTED: Color32 = Color32::from_rgb(0x6A, 0x68, 0x64);
    pub const LINE: Color32 = Color32::from_rgb(0xCB, 0xC8, 0xC2);
    pub const PANEL: Color32 = Color32::from_rgb(0xF2, 0xF1, 0xEE);
    pub const DESK: Color32 = Color32::from_rgb(0xE3, 0xE1, 0xDC);
    pub const TRACK: Color32 = Color32::from_rgb(0xE6, 0xE4, 0xE0);
    pub const HOVER: Color32 = Color32::from_rgb(0xEA, 0xE8, 0xE4);
    pub const ACCENT: Color32 = Color32::from_rgb(0x2F, 0x5F, 0x95);
    pub const SELECT: Color32 = Color32::from_rgb(0xDB, 0xE5, 0xF0);
    pub const BUTTON: Color32 = Color32::from_rgb(0x2B, 0x2B, 0x2B);
    pub const MAT: Color32 = Color32::from_rgb(0x38, 0x3B, 0x3E);
    pub const MAT_FINE: Color32 = Color32::from_rgb(0x41, 0x44, 0x47);
    pub const MAT_MINOR: Color32 = Color32::from_rgb(0x4B, 0x4F, 0x52);
    pub const MAT_MAJOR: Color32 = Color32::from_rgb(0x62, 0x66, 0x69);
    pub const MAT_AXIS: Color32 = Color32::from_rgb(0xC4, 0xC7, 0xC9);
    pub const MARK: Color32 = Color32::from_rgb(0xF2, 0xC9, 0x4C);
    pub const DANGER: Color32 = Color32::from_rgb(0xB4, 0x47, 0x3A);
}

fn stroke(width: f32, color: Color32) -> Stroke {
    Stroke::new(width, color)
}

fn bold() -> FontFamily {
    FontFamily::Name("bold".into())
}

fn apply_theme(ctx: &Context) {
    use theme::*;
    let mut v = Visuals::light();
    v.panel_fill = PANEL;
    v.window_fill = Color32::WHITE;
    v.extreme_bg_color = Color32::WHITE;
    v.faint_bg_color = TRACK;
    v.window_stroke = stroke(1., LINE);
    v.window_corner_radius = CornerRadius::same(3);
    v.menu_corner_radius = CornerRadius::same(2);
    v.selection.bg_fill = SELECT;
    v.selection.stroke = stroke(1., ACCENT);
    v.window_shadow.blur = 8;
    v.window_shadow.offset = [0, 2];
    v.popup_shadow.blur = 6;
    v.popup_shadow.offset = [0, 2];
    let r = CornerRadius::same(2);
    let w = &mut v.widgets;
    w.noninteractive.bg_stroke = stroke(1., LINE);
    w.noninteractive.fg_stroke = stroke(1., INK);
    w.noninteractive.corner_radius = r;
    w.inactive.weak_bg_fill = Color32::WHITE;
    w.inactive.bg_fill = TRACK;
    w.inactive.bg_stroke = stroke(1., LINE);
    w.inactive.fg_stroke = stroke(1., INK);
    w.inactive.corner_radius = r;
    w.hovered.weak_bg_fill = HOVER;
    w.hovered.bg_fill = Color32::from_rgb(0xD8, 0xD5, 0xCF);
    w.hovered.bg_stroke = stroke(1., Color32::from_rgb(0x9A, 0x97, 0x91));
    w.hovered.fg_stroke = stroke(1., INK);
    w.hovered.corner_radius = r;
    w.hovered.expansion = 0.;
    w.active.weak_bg_fill = SELECT;
    w.active.bg_fill = SELECT;
    w.active.bg_stroke = stroke(1., ACCENT);
    w.active.fg_stroke = stroke(1., INK);
    w.active.corner_radius = r;
    w.active.expansion = 0.;
    w.open = w.active;
    ctx.set_visuals(v);
    ctx.style_mut(|style| {
        style.spacing.item_spacing = vec2(6., 6.);
        style.spacing.button_padding = vec2(9., 3.);
        style.spacing.interact_size = vec2(60., 24.);
        style.spacing.combo_width = 150.;
        style.spacing.indent = 12.;
        use FontFamily::Proportional;
        style.text_styles = [
            (TextStyle::Small, FontId::new(11.5, Proportional)),
            (TextStyle::Body, FontId::new(13.5, Proportional)),
            (TextStyle::Button, FontId::new(13.5, Proportional)),
            (
                TextStyle::Monospace,
                FontId::new(12.5, FontFamily::Monospace),
            ),
            (TextStyle::Heading, FontId::new(13.5, bold())),
        ]
        .into();
    });
}

/// Window title, including the version from Cargo.toml.
const APP_TITLE: &str = concat!("鑰匙圈工作室 v", env!("CARGO_PKG_VERSION"));

const SIDES: [(&str, &str); 2] = [("front", "正面"), ("back", "反面")];
const FONTS: [(&str, &str); 5] = [
    ("sans", "思源黑體"),
    ("sans-bold", "思源黑體粗體"),
    ("serif", "思源宋體"),
    ("serif-bold", "思源宋體粗體"),
    ("wenkai", "霞鶩文楷"),
];
const MAX_TEXTS: usize = 30;
const MAX_HOLES: usize = 24;

fn n(v: &Value, key: &str) -> f64 {
    v[key].as_f64().unwrap_or_default()
}
fn s<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or_default()
}
fn color(v: &Value, key: &str) -> Color32 {
    let rgb = u32::from_str_radix(s(v, key).trim_start_matches('#'), 16).unwrap_or(0);
    Color32::from_rgb((rgb >> 16) as u8, (rgb >> 8) as u8, rgb as u8)
}
fn list<'a>(p: &'a Value, key: &str) -> &'a Vec<Value> {
    p[key].as_array().unwrap()
}
fn list_mut<'a>(p: &'a mut Value, key: &str) -> &'a mut Vec<Value> {
    p[key].as_array_mut().unwrap()
}
fn new_id() -> String {
    format!(
        "native-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    )
}
fn layer_name(b: &Value) -> String {
    s(b, "text")
        .lines()
        .next()
        .filter(|x| !x.trim().is_empty())
        .unwrap_or("空白文字框")
        .chars()
        .take(14)
        .collect()
}
fn angle(x: f64, y: f64) -> f64 {
    y.atan2(x).to_degrees()
}
fn snap(v: f64, candidates: impl IntoIterator<Item = f64>) -> f64 {
    candidates
        .into_iter()
        .filter(|c| (v - c).abs() < 0.8)
        .min_by(|a, b| (v - a).abs().total_cmp(&(v - b).abs()))
        .unwrap_or((v * 100.0).round() / 100.0)
}

// ---------- form widgets ----------

fn row_label(ui: &mut Ui, label: &str) {
    ui.label(RichText::new(label).color(theme::MUTED));
}
fn number(
    ui: &mut Ui,
    v: &mut Value,
    key: &str,
    label: &str,
    suffix: &str,
    range: (f64, f64),
    speed: f64,
) {
    let mut value = n(v, key);
    row_label(ui, label);
    if ui
        .add(
            DragValue::new(&mut value)
                .range(range.0..=range.1)
                .speed(speed)
                .max_decimals(2)
                .suffix(suffix),
        )
        .on_hover_text("拖曳調整，或雙擊輸入數值")
        .changed()
    {
        v[key] = json!(value);
    }
    ui.end_row();
}
fn segmented(ui: &mut Ui, v: &mut Value, key: &str, values: &[(&str, &str)]) {
    Frame::new()
        .fill(theme::TRACK)
        .corner_radius(2)
        .inner_margin(Margin::same(2))
        .show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing.x = 2.;
                for &(id, text) in values {
                    let on = s(v, key) == id;
                    let label =
                        RichText::new(text).color(if on { theme::INK } else { theme::MUTED });
                    let button = Button::new(label)
                        .fill(if on {
                            Color32::WHITE
                        } else {
                            Color32::TRANSPARENT
                        })
                        .stroke(if on {
                            stroke(1., theme::LINE)
                        } else {
                            Stroke::NONE
                        });
                    if ui.add(button).clicked() {
                        v[key] = json!(id);
                    }
                }
            });
        });
}
fn choice(ui: &mut Ui, v: &mut Value, key: &str, values: &[(&str, &str)]) {
    let current = values
        .iter()
        .find(|(id, _)| *id == s(v, key))
        .map_or("", |(_, text)| *text);
    ComboBox::from_id_salt(key)
        .selected_text(current)
        .show_ui(ui, |ui| {
            for &(id, text) in values {
                if ui.selectable_label(s(v, key) == id, text).clicked() {
                    v[key] = json!(id);
                }
            }
        });
}
fn color_edit(ui: &mut Ui, v: &mut Value, key: &str, label: &str) {
    let mut chosen = color(v, key);
    row_label(ui, label);
    ui.horizontal(|ui| {
        if ui.color_edit_button_srgba(&mut chosen).changed() {
            v[key] = json!(format!(
                "#{:02X}{:02X}{:02X}",
                chosen.r(),
                chosen.g(),
                chosen.b()
            ));
        }
        ui.label(RichText::new(s(v, key)).small().color(theme::MUTED));
    });
    ui.end_row();
}
fn form(ui: &mut Ui, id: &str, add: impl FnOnce(&mut Ui)) {
    Grid::new(id)
        .num_columns(2)
        .spacing([14., 8.])
        .min_col_width(72.)
        .show(ui, add);
}
fn section(ui: &mut Ui, title: &str, add: impl FnOnce(&mut Ui)) {
    CollapsingHeader::new(RichText::new(title).heading())
        .default_open(true)
        .show_unindented(ui, |ui| {
            ui.add_space(4.);
            add(ui);
            ui.add_space(10.);
        });
}
fn primary(text: &str) -> Button<'static> {
    Button::new(RichText::new(text).color(Color32::WHITE).family(bold()))
        .fill(theme::BUTTON)
        .stroke(Stroke::NONE)
        .corner_radius(2)
        .min_size(vec2(0., 26.))
}

/// A tile with a tiny outline drawing of the board shape.
fn shape_tile(ui: &mut Ui, on: bool, shape: &str, label: &str) -> Response {
    let (rect, response) = ui.allocate_exact_size(vec2(70., 58.), Sense::click());
    let visuals = ui.style().interact_selectable(&response, on);
    let painter = ui.painter();
    painter.rect(
        rect,
        2.,
        if on { theme::SELECT } else { Color32::WHITE },
        stroke(
            1.,
            if on {
                theme::ACCENT
            } else {
                visuals.bg_stroke.color
            },
        ),
        StrokeKind::Inside,
    );
    let icon = Rect::from_center_size(rect.center() - vec2(0., 8.), vec2(32., 20.));
    let stroke = stroke(1.4, if on { theme::ACCENT } else { theme::MUTED });
    match shape {
        "oval" => {
            let points = (0..=40)
                .map(|i| {
                    let t = i as f32 / 40. * std::f32::consts::TAU;
                    icon.center() + vec2(t.cos() * 16., t.sin() * 10.)
                })
                .collect();
            painter.add(Shape::line(points, stroke));
        }
        "rounded" => {
            painter.rect_stroke(icon, 6., stroke, StrokeKind::Middle);
        }
        _ => {
            painter.rect_stroke(icon, 0., stroke, StrokeKind::Middle);
        }
    }
    painter.text(
        pos2(rect.center().x, rect.bottom() - 12.),
        Align2::CENTER_CENTER,
        label,
        FontId::proportional(12.),
        if on { theme::INK } else { theme::MUTED },
    );
    response
}

#[derive(Clone, Copy)]
enum DragTarget {
    Hole(usize),
    Text(usize),
    Resize {
        index: usize,
        fixed: [f64; 2],
        original: [f64; 2],
        size: f64,
        corner: [bool; 2],
    },
}
enum Area {
    Circle(Pos2, f32),
    Box(Rect),
}
impl Area {
    fn contains(&self, point: Pos2) -> bool {
        match *self {
            Area::Circle(center, radius) => center.distance(point) <= radius,
            Area::Box(rect) => rect.contains(point),
        }
    }
}
struct Drag {
    target: DragTarget,
    side: &'static str,
    original: [f64; 2],
    pointer: Pos2,
    last: Option<Pos2>,
    group_angle: f64,
}
struct Status {
    text: String,
    error: bool,
}
struct App {
    worker: Worker,
    preview: Preview,
    side: &'static str,
    text: Option<usize>,
    hole: usize,
    drag: Option<Drag>,
    status: Status,
    autosave: PathBuf,
    project_path: Option<PathBuf>,
    shown_title: String,
    pending_save: bool,
    last_edit: std::time::Instant,
}

impl App {
    fn new(
        mut worker: Worker,
        autosave: PathBuf,
        default_project: PathBuf,
    ) -> Result<Self, String> {
        let mut status = Status {
            text: "已就緒".into(),
            error: false,
        };
        let preview = match fs::read(&autosave) {
            Ok(data) => match serde_json::from_slice::<Value>(&data)
                .map_err(|e| e.to_string())
                .and_then(|project| worker.call(json!({"op":"preview","project":project})))
            {
                Ok(preview) => {
                    status.text = "已載入上次的自動暫存".into();
                    preview
                }
                Err(error) => {
                    status = Status {
                        text: format!("無法開啟自動暫存：{error}"),
                        error: true,
                    };
                    worker.call(json!({"op":"fresh"}))?
                }
            },
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                let default = fs::read(&default_project)
                    .map_err(|e| e.to_string())
                    .and_then(|data| {
                        serde_json::from_slice::<Value>(&data).map_err(|e| e.to_string())
                    })
                    .and_then(|project| worker.call(json!({"op":"preview","project":project})));
                match default {
                    Ok(preview) => preview,
                    Err(_) => worker.call(json!({"op":"fresh"}))?,
                }
            }
            Err(error) => return Err(error.to_string()),
        };
        Ok(Self {
            worker,
            preview,
            side: "front",
            text: None,
            hole: 0,
            drag: None,
            status,
            autosave,
            project_path: None,
            shown_title: String::new(),
            pending_save: false,
            last_edit: std::time::Instant::now(),
        })
    }

    fn info(&mut self, text: impl Into<String>) {
        self.status = Status {
            text: text.into(),
            error: false,
        };
    }
    fn error(&mut self, text: impl Into<String>) {
        self.status = Status {
            text: text.into(),
            error: true,
        };
    }

    fn apply(&mut self, request: Value) {
        match self.worker.call(request) {
            Ok(preview) => {
                self.preview = preview;
                self.info("已更新");
                self.pending_save = true;
                self.last_edit = std::time::Instant::now();
            }
            Err(error) => self.error(error),
        }
        self.hole = self
            .hole
            .min(list(&self.preview.project, "holes").len().saturating_sub(1));
        self.text = self
            .text
            .filter(|&i| i < list(&self.preview.project, self.side).len());
    }

    fn save_autosave(&mut self) {
        if !self.pending_save {
            return;
        }
        let temp = self
            .autosave
            .with_extension(format!("{}.tmp", std::process::id()));
        let result = fs::create_dir_all(self.autosave.parent().unwrap())
            .and_then(|_| fs::write(&temp, self.preview.project.to_string()))
            .and_then(|_| fs::rename(&temp, &self.autosave));
        match result {
            Err(error) => self.error(format!("自動暫存失敗：{error}")),
            Ok(()) if !self.status.error => self.info("已自動暫存"),
            Ok(()) => {}
        }
        self.pending_save = false;
    }

    // ---------- file actions ----------

    fn open_project(&mut self) {
        let Some(path) = rfd::FileDialog::new()
            .add_filter("鑰匙圈專案", &["json"])
            .pick_file()
        else {
            return;
        };
        match fs::read(&path)
            .map_err(|e| e.to_string())
            .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).map_err(|e| e.to_string()))
        {
            Ok(project) => {
                self.apply(json!({"op":"preview","project":project}));
                if !self.status.error {
                    self.side = "front";
                    self.text = None;
                    self.hole = 0;
                    self.info(format!("已開啟 {}", file_name(&path)));
                    self.project_path = Some(path);
                }
            }
            Err(error) => self.error(format!("無法開啟專案：{error}")),
        }
    }

    fn save_project(&mut self, ask: bool) {
        let path = match (&self.project_path, ask) {
            (Some(path), false) => path.clone(),
            _ => {
                let Some(path) = rfd::FileDialog::new()
                    .add_filter("鑰匙圈專案", &["json"])
                    .set_file_name("keychain.block.json")
                    .save_file()
                else {
                    return;
                };
                path
            }
        };
        match serde_json::to_vec_pretty(&self.preview.project)
            .map_err(|e| e.to_string())
            .and_then(|data| fs::write(&path, data).map_err(|e| e.to_string()))
        {
            Ok(()) => {
                self.info(format!("已儲存 {}", file_name(&path)));
                self.project_path = Some(path);
            }
            Err(error) => self.error(format!("儲存失敗：{error}")),
        }
    }

    fn export_3mf(&mut self) {
        match self
            .worker
            .call::<Vec<u8>>(json!({"op":"export","project":self.preview.project}))
        {
            Ok(bytes) => {
                let name = self
                    .project_path
                    .as_ref()
                    .and_then(|p| {
                        p.file_name()?
                            .to_str()?
                            .split('.')
                            .next()
                            .map(str::to_owned)
                    })
                    .unwrap_or_else(|| "keychain".into());
                if let Some(path) = rfd::FileDialog::new()
                    .add_filter("3MF", &["3mf"])
                    .set_file_name(format!("{name}.3mf"))
                    .save_file()
                {
                    match fs::write(&path, bytes) {
                        Ok(()) => self.info(format!("已匯出 {}", file_name(&path))),
                        Err(error) => self.error(format!("匯出失敗：{error}")),
                    }
                }
            }
            Err(error) => self.error(format!("無法匯出：{error}")),
        }
    }

    // ---------- text-box actions ----------

    fn add_text(&mut self, p: &mut Value, side: &'static str) {
        if list(p, side).len() >= MAX_TEXTS {
            self.error(format!("每一面最多 {MAX_TEXTS} 個文字框"));
            return;
        }
        let color = p["textColor"].clone();
        self.side = side;
        self.text = Some(list(p, side).len());
        list_mut(p, side).push(
            json!({"id":new_id(),"text":"文字","font":"sans","fontSize":7,
            "width":14,"x":-7,"y":-5,"align":"center","color":color,"expand":0.1,"visible":true}),
        );
    }

    fn duplicate_text(&mut self, p: &mut Value) {
        let Some(i) = self.text.filter(|&i| i < list(p, self.side).len()) else {
            return;
        };
        if list(p, self.side).len() >= MAX_TEXTS {
            self.error(format!("每一面最多 {MAX_TEXTS} 個文字框"));
            return;
        }
        let mut copy = p[self.side][i].clone();
        copy["id"] = json!(new_id());
        copy["x"] = json!(n(&copy, "x") + 2.);
        copy["y"] = json!(n(&copy, "y") + 2.);
        self.text = Some(list(p, self.side).len());
        list_mut(p, self.side).push(copy);
    }

    fn delete_text(&mut self, p: &mut Value, side: &'static str, i: usize) {
        if i >= list(p, side).len() {
            return;
        }
        list_mut(p, side).remove(i);
        if self.side == side {
            self.text = self.text.and_then(|j| match j.cmp(&i) {
                std::cmp::Ordering::Less => Some(j),
                std::cmp::Ordering::Equal => None,
                std::cmp::Ordering::Greater => Some(j - 1),
            });
        }
    }

    fn move_layer(
        &mut self,
        p: &mut Value,
        (source, index): (&'static str, usize),
        side: &'static str,
        mut target: usize,
    ) {
        if index >= list(p, source).len() || (side != source && list(p, side).len() >= MAX_TEXTS) {
            return;
        }
        let item = list_mut(p, source).remove(index);
        if source == side && index < target {
            target -= 1;
        }
        list_mut(p, side).insert(target, item);
        self.side = side;
        self.text = Some(target);
    }

    fn shortcuts(&mut self, ctx: &Context, p: &mut Value) {
        let typing = ctx.wants_keyboard_input();
        let idle = ctx.memory(|m| m.focused().is_none());
        let (open, save_as, save, export, duplicate, delete, escape, nudge) = ctx.input_mut(|i| {
            let step = if i.modifiers.shift { 1.0 } else { 0.1 };
            let mut nudge = [0.0, 0.0];
            if idle {
                for (key, d) in [
                    (Key::ArrowLeft, [-step, 0.]),
                    (Key::ArrowRight, [step, 0.]),
                    (Key::ArrowUp, [0., -step]),
                    (Key::ArrowDown, [0., step]),
                ] {
                    if i.key_pressed(key) {
                        nudge[0] += d[0];
                        nudge[1] += d[1];
                    }
                }
            }
            (
                i.consume_key(Modifiers::COMMAND, Key::O),
                i.consume_key(Modifiers::COMMAND | Modifiers::SHIFT, Key::S),
                i.consume_key(Modifiers::COMMAND, Key::S),
                i.consume_key(Modifiers::COMMAND, Key::E),
                !typing && i.consume_key(Modifiers::COMMAND, Key::D),
                !typing && i.consume_key(Modifiers::NONE, Key::Delete),
                !typing && i.consume_key(Modifiers::NONE, Key::Escape),
                nudge,
            )
        });
        if open {
            self.open_project();
            *p = self.preview.project.clone();
            return;
        }
        if save_as {
            self.save_project(true);
        } else if save {
            self.save_project(false);
        }
        if export {
            self.export_3mf();
        }
        if duplicate {
            self.duplicate_text(p);
        }
        if escape {
            self.text = None;
        }
        if let Some(i) = self.text.filter(|&i| i < list(p, self.side).len()) {
            if delete {
                self.delete_text(p, self.side, i);
            } else if nudge != [0.0, 0.0] {
                let b = &mut p[self.side][i];
                b["x"] = json!(((n(b, "x") + nudge[0]) * 100.).round() / 100.);
                b["y"] = json!(((n(b, "y") + nudge[1]) * 100.).round() / 100.);
            }
        }
    }

    // ---------- panels ----------

    fn top_bar(&mut self, ui: &mut Ui, p: &mut Value) {
        ui.horizontal(|ui| {
            ui.label(
                RichText::new("鑰匙圈工作室")
                    .family(bold())
                    .size(15.)
                    .color(theme::INK),
            );
            if let Some(path) = &self.project_path {
                ui.label(RichText::new(file_name(path)).color(theme::MUTED));
            }
            ui.add_space(16.);
            if ui
                .button("開啟")
                .on_hover_text("開啟專案 JSON（Ctrl+O）")
                .clicked()
            {
                self.open_project();
                *p = self.preview.project.clone();
            }
            if ui
                .button("儲存")
                .on_hover_text("儲存專案（Ctrl+S）")
                .clicked()
            {
                self.save_project(false);
            }
            if ui
                .button("另存新檔")
                .on_hover_text("另存專案（Ctrl+Shift+S）")
                .clicked()
            {
                self.save_project(true);
            }
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                if ui
                    .add(primary("匯出 3MF"))
                    .on_hover_text("匯出拓竹相容多色 3MF（Ctrl+E）")
                    .clicked()
                {
                    self.export_3mf();
                }
            });
        });
    }

    fn status_bar(&self, ui: &mut Ui) {
        let p = &self.preview.project;
        ui.horizontal(|ui| {
            let (dot, text) = if self.status.error {
                (theme::DANGER, theme::DANGER)
            } else {
                (theme::MAT_MAJOR, theme::MUTED)
            };
            let (rect, _) = ui.allocate_exact_size(vec2(8., 8.), Sense::hover());
            ui.painter().circle_filled(rect.center(), 3.5, dot);
            ui.label(RichText::new(&self.status.text).color(text));
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                let shape = match s(p, "shape") {
                    "oval" => "橢圓",
                    "rounded" => "圓角矩形",
                    _ => "矩形",
                };
                let faces = if p["mode"] == "double" {
                    "雙面"
                } else {
                    "單面"
                };
                for part in [
                    format!("底板 {} mm", n(p, "baseThickness")),
                    format!("{} 孔", list(p, "holes").len()),
                    faces.to_owned(),
                    format!("{shape} {} × {} mm", n(p, "width"), n(p, "height")),
                ] {
                    ui.label(RichText::new(part).small().color(theme::MUTED));
                    ui.separator();
                }
            });
        });
    }

    fn settings(&mut self, ui: &mut Ui, p: &mut Value) {
        section(ui, "底板", |ui| {
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing.x = 6.;
                for (id, label) in [("oval", "橢圓"), ("rectangle", "矩形"), ("rounded", "圓角")]
                {
                    if shape_tile(ui, p["shape"] == id, id, label).clicked() {
                        p["shape"] = json!(id);
                    }
                }
            });
            ui.add_space(6.);
            form(ui, "board", |ui| {
                number(ui, p, "width", "寬度", " mm", (15., 180.), 0.5);
                number(ui, p, "height", "高度", " mm", (15., 180.), 0.5);
                if p["shape"] == "rounded" {
                    number(ui, p, "radius", "圓角", " mm", (0., 40.), 0.25);
                }
                color_edit(ui, p, "baseColor", "底板顏色");
                color_edit(ui, p, "textColor", "新文字顏色");
            });
        });

        section(ui, "穿孔", |ui| self.hole_settings(ui, p));

        section(ui, "製作方式", |ui| {
            form(ui, "make", |ui| {
                row_label(ui, "面數");
                segmented(ui, p, "mode", &[("single", "單面"), ("double", "雙面")]);
                ui.end_row();
                if p["mode"] == "single" {
                    row_label(ui, "文字");
                    segmented(ui, p, "textMode", &[("inlay", "內嵌"), ("raised", "凸出")]);
                    ui.end_row();
                }
                number(ui, p, "baseThickness", "底板厚度", " mm", (0.6, 30.), 0.1);
                if p["mode"] == "double" || p["textMode"] == "raised" {
                    number(ui, p, "raisedHeight", "凸字高度", " mm", (0.1, 10.), 0.1);
                }
                if p["mode"] == "double" || p["textMode"] == "inlay" {
                    number(ui, p, "inlayDepth", "嵌字深度", " mm", (0.1, 29.8), 0.1);
                }
                number(ui, p, "strokeTarget", "目標筆畫", " mm", (0., 1.2), 0.01);
            });
            ui.label(
                RichText::new("目標筆畫依切片線寬設定，填 0 關閉自動加寬。")
                    .small()
                    .color(theme::MUTED),
            );
        });
    }

    fn hole_settings(&mut self, ui: &mut Ui, p: &mut Value) {
        let count = list(p, "holes").len();
        ui.horizontal_wrapped(|ui| {
            ui.spacing_mut().item_spacing.x = 4.;
            for i in 0..count {
                let on = self.hole == i;
                let label = RichText::new(format!("{}", i + 1)).color(if on {
                    theme::INK
                } else {
                    theme::MUTED
                });
                if ui
                    .add(Button::new(label).min_size(vec2(28., 26.)).fill(if on {
                        theme::MARK
                    } else {
                        Color32::WHITE
                    }))
                    .on_hover_text(format!("選取孔 {}", i + 1))
                    .clicked()
                {
                    self.hole = i;
                }
            }
            if ui
                .add_enabled(
                    count < MAX_HOLES,
                    Button::new("＋").min_size(vec2(28., 26.)),
                )
                .on_hover_text("新增孔")
                .clicked()
            {
                let mut h = list(p, "holes")[self.hole].clone();
                let a = (count as f64 - 1.0) * 45.0 - 90.0;
                h["x"] = json!(89. * a.to_radians().cos());
                h["y"] = json!(89. * a.to_radians().sin());
                list_mut(p, "holes").push(h);
                self.hole = count;
                if p["holeGroup"]["distribution"] == "angle" {
                    let spacing = n(&p["holeGroup"], "spacing").min(359. / count as f64);
                    p["holeGroup"]["spacing"] = json!(spacing);
                }
            }
        });
        let count = list(p, "holes").len();
        if count <= 1 {
            p["holeGroup"]["mode"] = json!("free");
        }
        let grouped = p["holeGroup"]["mode"] == "edge";
        form(ui, "holes", |ui| {
            let group = &mut p["holeGroup"];
            if count > 1 {
                row_label(ui, "排列");
                segmented(
                    ui,
                    group,
                    "mode",
                    &[("free", "各孔獨立"), ("edge", "沿外緣")],
                );
                ui.end_row();
            }
            if grouped {
                row_label(ui, "間距方式");
                choice(
                    ui,
                    group,
                    "distribution",
                    &[("distance", "固定孔中心距"), ("angle", "固定中心角度")],
                );
                ui.end_row();
                number(ui, group, "angle", "孔組方向", "°", (-3600., 3600.), 1.);
                if group["distribution"] == "distance" {
                    number(ui, group, "distance", "孔中心距", " mm", (2., 180.), 0.1);
                } else {
                    number(ui, group, "spacing", "孔間角度", "°", (1., 180.), 1.);
                }
            }
            ui.label(
                RichText::new(format!("孔 {}", self.hole + 1))
                    .family(bold())
                    .color(theme::INK),
            );
            ui.end_row();
            let h = &mut p["holes"][self.hole];
            number(ui, h, "diameter", "孔徑", " mm", (2., 15.), 0.1);
            number(ui, h, "wall", "孔邊", " mm", (1., 8.), 0.1);
            if !grouped {
                number(ui, h, "x", "X", " mm", (-90., 90.), 0.1);
                number(ui, h, "y", "Y", " mm", (-90., 90.), 0.1);
            }
        });
        let grouped = p["holeGroup"]["mode"] == "edge";
        ui.horizontal(|ui| {
            if ui
                .add_enabled(
                    count > 1,
                    Button::new(RichText::new(format!("刪除孔 {}", self.hole + 1)).color(
                        if count > 1 {
                            theme::DANGER
                        } else {
                            theme::MUTED
                        },
                    )),
                )
                .clicked()
            {
                list_mut(p, "holes").remove(self.hole);
                self.hole = self.hole.min(count - 2);
            }
        });
        ui.label(
            RichText::new(if grouped {
                "拖曳任一孔，整組沿外緣旋轉。"
            } else {
                "在畫布上拖曳孔可直接移動。"
            })
            .small()
            .color(theme::MUTED),
        );
    }

    fn layers(&mut self, ui: &mut Ui, p: &mut Value) {
        for (side, name) in SIDES {
            let enabled = side == "front" || p["mode"] == "double";
            ui.horizontal(|ui| {
                ui.label(RichText::new(name).heading());
                ui.label(
                    RichText::new(format!("{}", list(p, side).len()))
                        .small()
                        .color(theme::MUTED),
                );
                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                    if ui
                        .add_enabled(enabled, Button::new("＋ 文字"))
                        .on_hover_text(format!("在{name}新增文字框"))
                        .clicked()
                    {
                        self.add_text(p, side);
                    }
                });
            });
            if !enabled {
                ui.label(
                    RichText::new("切換為「雙面」後可在反面加字。")
                        .small()
                        .color(theme::MUTED),
                );
                ui.add_space(10.);
                continue;
            }
            let count = list(p, side).len();
            if count == 0 {
                let (rect, drop) =
                    ui.allocate_exact_size(vec2(ui.available_width(), 40.), Sense::hover());
                ui.painter()
                    .rect_stroke(rect, 2., stroke(1., theme::LINE), StrokeKind::Inside);
                ui.painter().text(
                    rect.center(),
                    Align2::CENTER_CENTER,
                    "尚無文字，按「＋ 文字」或拖曳圖層到這裡",
                    FontId::proportional(12.),
                    theme::MUTED,
                );
                if let Some(source) = drop.dnd_release_payload::<(&'static str, usize)>() {
                    self.move_layer(p, *source, side, 0);
                }
            }
            for i in (0..count).rev() {
                let selected = self.side == side && self.text == Some(i);
                let b = &p[side][i];
                let label = layer_name(b);
                let visible = b["visible"] == true;
                let dot = color(b, "color");
                let mut action = None;
                let row = Frame::new()
                    .fill(if selected {
                        theme::SELECT
                    } else {
                        Color32::TRANSPARENT
                    })
                    .stroke(if selected {
                        stroke(1., theme::ACCENT)
                    } else {
                        Stroke::NONE
                    })
                    .corner_radius(2)
                    .inner_margin(Margin::symmetric(6, 3))
                    .show(ui, |ui| {
                        ui.set_width(ui.available_width());
                        ui.horizontal(|ui| {
                            ui.spacing_mut().item_spacing.x = 4.;
                            ui.dnd_drag_source(ui.id().with((side, i)), (side, i), |ui| {
                                ui.label(RichText::new("≡").color(theme::MUTED));
                            })
                            .response
                            .on_hover_text("拖曳以調整順序或移到另一面");
                            let (r, _) = ui.allocate_exact_size(vec2(12., 12.), Sense::hover());
                            ui.painter().circle(
                                r.center(),
                                5.,
                                dot,
                                stroke(1., Color32::from_black_alpha(50)),
                            );
                            let text = RichText::new(label).color(if visible {
                                theme::INK
                            } else {
                                theme::MUTED
                            });
                            let label_width = (ui.available_width() - 132.).max(40.);
                            ui.allocate_ui_with_layout(
                                vec2(label_width, 22.),
                                Layout::left_to_right(Align::Center),
                                |ui| {
                                    ui.set_min_width(label_width);
                                    if ui
                                        .add(Label::new(text).truncate().sense(Sense::click()))
                                        .clicked()
                                    {
                                        action = Some("select");
                                    }
                                },
                            );
                            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                ui.spacing_mut().button_padding = vec2(5., 1.);
                                if ui
                                    .small_button(RichText::new("×").color(theme::DANGER))
                                    .on_hover_text("刪除此文字框")
                                    .clicked()
                                {
                                    action = Some("delete");
                                }
                                if ui
                                    .add_enabled(i > 0, Button::new("↓").small())
                                    .on_hover_text("下移一層")
                                    .clicked()
                                {
                                    action = Some("down");
                                }
                                if ui
                                    .add_enabled(i + 1 < count, Button::new("↑").small())
                                    .on_hover_text("上移一層")
                                    .clicked()
                                {
                                    action = Some("up");
                                }
                                if ui
                                    .small_button(
                                        RichText::new(if visible { "顯示" } else { "隱藏" })
                                            .color(if visible { theme::INK } else { theme::MUTED }),
                                    )
                                    .on_hover_text("切換顯示")
                                    .clicked()
                                {
                                    action = Some("visibility");
                                }
                            });
                        });
                    });
                if let Some(source) = row.response.dnd_release_payload::<(&'static str, usize)>() {
                    let before = ui
                        .input(|input| input.pointer.interact_pos())
                        .is_some_and(|pos| pos.y < row.response.rect.center().y);
                    self.move_layer(p, *source, side, i + usize::from(before));
                    break;
                }
                match action {
                    Some("select") => {
                        self.side = side;
                        self.text = Some(i);
                    }
                    Some("visibility") => p[side][i]["visible"] = json!(!visible),
                    Some("up" | "down") => {
                        let j = if action == Some("up") { i + 1 } else { i - 1 };
                        list_mut(p, side).swap(i, j);
                        if self.side == side {
                            if self.text == Some(i) {
                                self.text = Some(j);
                            } else if self.text == Some(j) {
                                self.text = Some(i);
                            }
                        }
                    }
                    Some("delete") => self.delete_text(p, side, i),
                    _ => continue,
                }
                break;
            }
            ui.add_space(12.);
        }
    }

    fn text_settings(&mut self, ui: &mut Ui, p: &mut Value) {
        ui.label(RichText::new("文字").heading());
        let Some(i) = self.text.filter(|&i| i < list(p, self.side).len()) else {
            ui.label(
                RichText::new("在畫布或圖層清單點選文字框，即可在這裡編輯內容、字體與位置。")
                    .color(theme::MUTED),
            );
            return;
        };
        let double = p["mode"] == "double";
        let (width, height) = (n(p, "width"), n(p, "height"));
        // Prefer the measured geometry height so alignment matches the canvas.
        let side_name = if self.side == "front" {
            "正面"
        } else {
            "反面"
        };
        let measured = |p: &Value, preview: &Preview, side: &str, j: usize| {
            preview
                .layers(side)
                .get(j)
                .filter(|_| j < list(&preview.project, side).len())
                .map(|g| g.height as f64)
                .unwrap_or_else(|| {
                    n(&p[side][j], "fontSize")
                        * 1.3
                        * s(&p[side][j], "text").split('\n').count() as f64
                })
        };
        let box_height = measured(p, &self.preview, self.side, i);
        ui.label(
            RichText::new(format!("{side_name}・第 {} 層", i + 1))
                .small()
                .color(theme::MUTED),
        );
        let b = &mut p[self.side][i];
        let mut text = s(b, "text").to_owned();
        if ui
            .add(
                TextEdit::multiline(&mut text)
                    .id_salt("layer-content")
                    .hint_text("輸入文字，Enter 換行")
                    .desired_rows(3)
                    .desired_width(f32::INFINITY)
                    .char_limit(300),
            )
            .changed()
        {
            b["text"] = json!(text);
        }
        ui.add_space(4.);
        form(ui, "text-form", |ui| {
            row_label(ui, "字體");
            choice(ui, b, "font", &FONTS);
            ui.end_row();
            row_label(ui, "對齊");
            segmented(
                ui,
                b,
                "align",
                &[("left", "靠左"), ("center", "置中"), ("right", "靠右")],
            );
            ui.end_row();
            color_edit(ui, b, "color", "顏色");
            number(ui, b, "fontSize", "字高", " mm", (2., 40.), 0.1);
            number(ui, b, "expand", "筆畫加粗", " mm", (0., 0.4), 0.01);
            number(ui, b, "x", "X", " mm", (-180., 180.), 0.1);
            number(ui, b, "y", "Y", " mm", (-180., 180.), 0.1);
        });
        let box_width = n(b, "width");

        ui.add_space(6.);
        ui.label(RichText::new("對齊到").color(theme::MUTED));
        let mut targets = vec![(
            "底板".to_owned(),
            [-width / 2., -height / 2., width, height],
        )];
        for (index, other) in list(p, self.side).iter().enumerate() {
            if index == i {
                continue;
            }
            targets.push((
                format!("第 {} 層：{}", index + 1, layer_name(other)),
                [
                    n(other, "x"),
                    n(other, "y"),
                    n(other, "width"),
                    measured(p, &self.preview, self.side, index),
                ],
            ));
        }
        let key = ui.id().with("align-reference");
        let mut target = ui
            .data(|d| d.get_temp::<usize>(key).unwrap_or(0))
            .min(targets.len() - 1);
        ComboBox::from_id_salt(key)
            .width(ui.available_width())
            .selected_text(&targets[target].0)
            .show_ui(ui, |ui| {
                for (j, (name, _)) in targets.iter().enumerate() {
                    ui.selectable_value(&mut target, j, name);
                }
            });
        ui.data_mut(|d| d.insert_temp(key, target));
        let [x, y, w, h] = targets[target].1;
        let b = &mut p[self.side][i];
        for row in [
            [
                ("靠左", "x", x),
                ("水平置中", "x", x + (w - box_width) / 2.),
                ("靠右", "x", x + w - box_width),
            ],
            [
                ("靠上", "y", y),
                ("垂直置中", "y", y + (h - box_height) / 2.),
                ("靠下", "y", y + h - box_height),
            ],
        ] {
            ui.columns(3, |cols| {
                for (col, (label, field, value)) in cols.iter_mut().zip(row) {
                    if col
                        .add_sized([col.available_width(), 24.], Button::new(label))
                        .clicked()
                    {
                        b[field] = json!(value);
                    }
                }
            });
        }

        ui.add_space(8.);
        ui.horizontal_wrapped(|ui| {
            if ui
                .button("複製")
                .on_hover_text("複製文字框（Ctrl+D）")
                .clicked()
            {
                self.duplicate_text(p);
            }
            if double && ui.button("移到另一面").clicked() {
                let item = list_mut(p, self.side).remove(i);
                self.side = if self.side == "front" {
                    "back"
                } else {
                    "front"
                };
                self.text = Some(list(p, self.side).len());
                list_mut(p, self.side).push(item);
            }
            if ui
                .button(RichText::new("刪除").color(theme::DANGER))
                .on_hover_text("刪除文字框（Delete）")
                .clicked()
            {
                self.delete_text(p, self.side, i);
            }
        });
        ui.label(
            RichText::new("方向鍵微調 0.1 mm，按住 Shift 為 1 mm。")
                .small()
                .color(theme::MUTED),
        );
    }

    fn canvas(
        &mut self,
        ui: &mut Ui,
        side: &'static str,
        p: &mut Value,
        size: Vec2,
    ) -> Option<Value> {
        let (response, painter) = ui.allocate_painter(size, Sense::click_and_drag());
        let rect = response.rect;
        let (bw, bh) = (n(p, "width") as f32, n(p, "height") as f32);
        let scale = ((rect.width() - 40.) / (bw + 15.))
            .min((rect.height() - 60.) / (bh + 15.))
            .max(0.5);
        let center = rect.center() + vec2(0., 6.);
        let to_screen = |x: f32, y: f32| center + vec2(x, y) * scale;
        let xy = |pos: Pos2| {
            [
                (pos.x - center.x) as f64 / scale as f64,
                (pos.y - center.y) as f64 / scale as f64,
            ]
        };
        let mirror = if side == "back" { -1. } else { 1. };

        // Cutting mat: fine 1 mm lines when zoomed in, 5 mm and 10 mm grid, axes.
        painter.rect_filled(rect, 0., theme::MAT);
        let reach = (rect.size().max_elem() / scale / 2.).ceil() as i32 + 1;
        let lines = |step: i32, stroke: Stroke| {
            for i in (-reach / step)..=(reach / step) {
                let d = (i * step) as f32;
                let x = to_screen(d, 0.).x;
                let y = to_screen(0., d).y;
                if x > rect.left() + 2. && x < rect.right() - 2. {
                    painter.vline(x, rect.shrink(2.).y_range(), stroke);
                }
                if y > rect.top() + 2. && y < rect.bottom() - 2. {
                    painter.hline(rect.shrink(2.).x_range(), y, stroke);
                }
            }
        };
        if scale >= 8. {
            lines(1, stroke(1., theme::MAT_FINE));
        }
        lines(5, stroke(1., theme::MAT_MINOR));
        lines(10, stroke(1., theme::MAT_MAJOR));
        let axis = stroke(1., theme::MAT_AXIS);
        painter.vline(center.x, rect.shrink(2.).y_range(), axis);
        painter.hline(rect.shrink(2.).x_range(), center.y, axis);
        let label_step = if scale * 10. < 30. { 20 } else { 10 };
        let tick = FontId::proportional(10.);
        for i in (-reach / label_step)..=(reach / label_step) {
            if i == 0 {
                continue;
            }
            let d = (i * label_step) as f32;
            let x = to_screen(d, 0.).x;
            let y = to_screen(0., d).y;
            if x > rect.left() + 16. && x < rect.right() - 16. {
                painter.text(
                    pos2(x, center.y + 4.),
                    Align2::CENTER_TOP,
                    d.to_string(),
                    tick.clone(),
                    axis.color,
                );
            }
            if y > rect.top() + 34. && y < rect.bottom() - 24. {
                painter.text(
                    pos2(center.x + 5., y),
                    Align2::LEFT_CENTER,
                    d.to_string(),
                    tick.clone(),
                    axis.color,
                );
            }
        }
        painter.text(
            pos2(rect.right() - 10., center.y - 4.),
            Align2::RIGHT_BOTTOM,
            "X mm",
            FontId::proportional(11.),
            axis.color,
        );
        painter.text(
            pos2(center.x + 5., rect.top() + 34.),
            Align2::LEFT_TOP,
            "Y",
            FontId::proportional(11.),
            axis.color,
        );

        // Side chip.
        let chip = if side == "back" {
            "反面（由背面看）"
        } else {
            "正面"
        };
        let galley = painter.layout_no_wrap(chip.into(), FontId::new(12.5, bold()), theme::MAT);
        let chip_rect =
            Rect::from_min_size(rect.min + vec2(12., 10.), galley.size() + vec2(16., 8.));
        painter.rect_filled(chip_rect, 2., theme::MAT_AXIS);
        painter.galley(chip_rect.min + vec2(8., 4.), galley, theme::MAT);

        // Board with a soft drop shadow so it reads as a physical piece.
        self.preview
            .board
            .paint(&painter, Color32::from_black_alpha(70), |x, y| {
                to_screen(x * mirror, -y) + vec2(2.5, 4.)
            });
        self.preview
            .board
            .paint(&painter, color(p, "baseColor"), |x, y| {
                to_screen(x * mirror, -y)
            });

        if p["holeGroup"]["mode"] == "edge" {
            let [x, y] = self.preview.anchor;
            painter.extend(Shape::dashed_line(
                &[center, to_screen(x * mirror, y)],
                stroke(1., theme::MARK),
                4.,
                3.,
            ));
            painter.circle_stroke(to_screen(x * mirror, y), 4., stroke(1.5, theme::MARK));
        }

        let mut areas: Vec<(Area, DragTarget)> = Vec::new();
        let mut hole_areas = Vec::new();
        for (i, h) in list(&self.preview.project, "holes").iter().enumerate() {
            let pos = to_screen(n(h, "x") as f32 * mirror, n(h, "y") as f32);
            let radius = n(h, "diameter") as f32 * scale / 2.;
            let on = self.hole == i;
            painter.circle_stroke(
                pos,
                radius,
                stroke(
                    if on { 2. } else { 1.2 },
                    if on { theme::MARK } else { theme::MAT_AXIS },
                ),
            );
            painter.text(
                pos,
                Align2::CENTER_CENTER,
                (i + 1).to_string(),
                FontId::new(11., bold()),
                if on { theme::MARK } else { theme::MAT_AXIS },
            );
            hole_areas.push((Area::Circle(pos, radius.max(6.) + 2.), DragTarget::Hole(i)));
        }
        let mut text_areas = Vec::new();
        let hover = response.hover_pos();
        for (i, (b, geometry)) in list(&self.preview.project, side)
            .iter()
            .zip(self.preview.layers(side))
            .enumerate()
        {
            if b["visible"] != true {
                continue;
            }
            let (x, y, w, h) = (n(b, "x"), n(b, "y"), n(b, "width"), geometry.height as f64);
            for line in &geometry.lines {
                line.paint(&painter, color(b, "color"), |px, py| {
                    to_screen(x as f32 + px, y as f32 - py)
                });
            }
            let bounds = Rect::from_min_max(
                to_screen(x as f32, y as f32),
                to_screen((x + w) as f32, (y + h) as f32),
            );
            text_areas.push((Area::Box(bounds), DragTarget::Text(i)));
            let selected = self.side == side && self.text == Some(i);
            if selected {
                painter.rect_stroke(bounds, 2., stroke(1.5, theme::MARK), StrokeKind::Outside);
                for [right, bottom] in [[false, false], [true, false], [false, true], [true, true]]
                {
                    let original = [
                        if right { x + w } else { x },
                        if bottom { y + h } else { y },
                    ];
                    let handle = to_screen(original[0] as f32, original[1] as f32);
                    painter.rect(
                        Rect::from_center_size(handle, Vec2::splat(9.)),
                        2.,
                        Color32::WHITE,
                        stroke(1.5, theme::MARK),
                        StrokeKind::Middle,
                    );
                    areas.push((
                        Area::Circle(handle, 8.),
                        DragTarget::Resize {
                            index: i,
                            fixed: [
                                if right { x } else { x + w },
                                if bottom { y } else { y + h },
                            ],
                            original,
                            size: n(b, "fontSize"),
                            corner: [right, bottom],
                        },
                    ));
                }
            } else if hover.is_some_and(|h| bounds.contains(h)) && self.drag.is_none() {
                painter.rect_stroke(
                    bounds,
                    2.,
                    stroke(1., Color32::from_white_alpha(110)),
                    StrokeKind::Outside,
                );
            }
        }
        // Priority: resize handles, then holes, then the topmost text box.
        areas.extend(hole_areas);
        areas.extend(text_areas.into_iter().rev());
        let find = |point: Pos2| {
            areas
                .iter()
                .find(|(a, _)| a.contains(point))
                .map(|(_, t)| *t)
        };

        painter.text(
            rect.center_bottom() - vec2(0., 10.),
            Align2::CENTER_BOTTOM,
            "拖曳文字或孔移動　拖曳黃色角點縮放　Delete 刪除",
            FontId::proportional(11.),
            Color32::from_rgb(0x9A, 0x9E, 0xA1),
        );

        if let Some(point) = hover {
            let icon = match find(point) {
                _ if self.drag.is_some() => Some(CursorIcon::Grabbing),
                Some(DragTarget::Resize { corner: [r, b], .. }) => Some(if r == b {
                    CursorIcon::ResizeNwSe
                } else {
                    CursorIcon::ResizeNeSw
                }),
                Some(_) => Some(CursorIcon::Grab),
                None => None,
            };
            if let Some(icon) = icon {
                ui.ctx().set_cursor_icon(icon);
            }
        }

        let pointer = response.interact_pointer_pos();
        let origin = ui.input(|input| input.pointer.press_origin()).or(pointer);
        if response.clicked() || response.drag_started() {
            let hit = origin.and_then(find);
            self.side = side;
            self.text = match hit {
                Some(DragTarget::Text(i) | DragTarget::Resize { index: i, .. }) => Some(i),
                Some(DragTarget::Hole(i)) => {
                    self.hole = i;
                    None
                }
                None => None,
            };
            if response.drag_started() {
                if let (Some(target), Some(pointer)) = (hit, origin) {
                    let original = match target {
                        DragTarget::Hole(i) => [n(&p["holes"][i], "x"), n(&p["holes"][i], "y")],
                        DragTarget::Text(i) => [n(&p[side][i], "x"), n(&p[side][i], "y")],
                        DragTarget::Resize { original, .. } => original,
                    };
                    self.drag = Some(Drag {
                        target,
                        side,
                        original,
                        pointer,
                        last: None,
                        group_angle: n(&p["holeGroup"], "angle"),
                    });
                }
            }
        }
        if response.drag_stopped() {
            self.drag = None;
        }
        let drag = self.drag.as_mut().filter(|drag| drag.side == side)?;
        let pointer = pointer?;
        // Skip the geometry round-trip when the pointer has not moved.
        if drag.last == Some(pointer) {
            return None;
        }
        drag.last = Some(pointer);
        let [mx, my] = xy(pointer);
        let [sx, sy] = xy(drag.pointer);
        let [dx, dy] = [mx - sx, my - sy];
        let [x, y] = drag.original;
        match drag.target {
            DragTarget::Hole(_) if p["holeGroup"]["mode"] == "edge" => {
                let delta = angle(mx * mirror as f64, my) - angle(sx * mirror as f64, sy);
                Some(json!({"op":"rotate","project":p,"angle":drag.group_angle+delta}))
            }
            DragTarget::Hole(i) => {
                p["holes"][i]["x"] = json!((x + dx * mirror as f64).clamp(-90., 90.));
                p["holes"][i]["y"] = json!((y + dy).clamp(-90., 90.));
                Some(json!({"op":"hole","project":p,"index":i}))
            }
            DragTarget::Text(i) => {
                let b = &p[side][i];
                let w = n(b, "width");
                let h = self.preview.layers(side)[i].height as f64;
                let mut xs = vec![-n(p, "width") / 2., 0., n(p, "width") / 2.];
                let mut ys = vec![-n(p, "height") / 2., 0., n(p, "height") / 2.];
                for (j, b) in list(p, side).iter().enumerate() {
                    if i == j || b["visible"] != true {
                        continue;
                    }
                    let (x, y, w, h) = (
                        n(b, "x"),
                        n(b, "y"),
                        n(b, "width"),
                        self.preview.layers(side)[j].height as f64,
                    );
                    xs.extend([x, x + w / 2., x + w]);
                    ys.extend([y, y + h / 2., y + h]);
                }
                p[side][i]["x"] = json!(snap(
                    x + dx,
                    xs.into_iter().flat_map(|x| [x, x - w / 2., x - w])
                ));
                p[side][i]["y"] = json!(snap(
                    y + dy,
                    ys.into_iter().flat_map(|y| [y, y - h / 2., y - h])
                ));
                Some(json!({"op":"preview","project":p}))
            }
            DragTarget::Resize {
                index,
                fixed,
                original,
                size,
                corner,
            } => {
                let vx = original[0] - fixed[0];
                let vy = original[1] - fixed[1];
                let factor = 1. + (dx * vx + dy * vy) / (vx * vx + vy * vy);
                p[side][index]["fontSize"] = json!((size * factor).clamp(2., 40.));
                Some(
                    json!({"op":"resize","project":p,"side":side,"index":index,"fixed":fixed,"corner":corner}),
                )
            }
        }
    }
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

impl eframe::App for App {
    fn update(&mut self, ctx: &Context, _frame: &mut eframe::Frame) {
        let mut p = self.preview.project.clone();
        self.shortcuts(ctx, &mut p);
        let bar = |fill| {
            Frame::new()
                .fill(fill)
                .inner_margin(Margin::symmetric(12, 6))
        };
        TopBottomPanel::top("files")
            .frame(bar(Color32::WHITE).stroke(stroke(1., theme::LINE)))
            .show(ctx, |ui| self.top_bar(ui, &mut p));
        TopBottomPanel::bottom("status")
            .frame(bar(theme::PANEL).inner_margin(Margin::symmetric(12, 4)))
            .show(ctx, |ui| self.status_bar(ui));
        let side_frame = Frame::new()
            .fill(theme::PANEL)
            .inner_margin(Margin::symmetric(12, 10));
        SidePanel::left("settings")
            .frame(side_frame)
            .default_width(270.)
            .width_range(240.0..=380.)
            .resizable(true)
            .show(ctx, |ui| {
                ScrollArea::vertical().show(ui, |ui| self.settings(ui, &mut p));
            });
        if p["mode"] == "single" && self.side == "back" {
            self.side = "front";
            self.text = None;
        }
        SidePanel::right("layers")
            .frame(side_frame)
            .default_width(310.)
            .width_range(270.0..=440.)
            .resizable(true)
            .show(ctx, |ui| {
                ScrollArea::vertical().show(ui, |ui| {
                    self.layers(ui, &mut p);
                    ui.separator();
                    ui.add_space(6.);
                    self.text_settings(ui, &mut p);
                });
            });
        let mut request = None;
        CentralPanel::default()
            .frame(
                Frame::new()
                    .fill(theme::DESK)
                    .inner_margin(Margin::same(10)),
            )
            .show(ctx, |ui| {
                let editing_settings = p != self.preview.project;
                let mut canvas_project = self.preview.project.clone();
                let double = canvas_project["mode"] == "double";
                let gap = 12.;
                let avail = ui.available_size();
                let (bw, bh) = (
                    n(&canvas_project, "width") as f32 + 15.,
                    n(&canvas_project, "height") as f32 + 15.,
                );
                let fit = |size: Vec2| ((size.x - 40.) / bw).min((size.y - 60.) / bh);
                let beside = vec2((avail.x - gap) / 2., avail.y);
                let stacked = vec2(avail.x, (avail.y - gap) / 2.);
                // Two sides go side by side or stacked, whichever shows the board larger.
                let vertical = double && fit(stacked) > fit(beside);
                let size = match (double, vertical) {
                    (false, _) => avail,
                    (true, true) => stacked,
                    (true, false) => beside,
                };
                let layout = if vertical {
                    Layout::top_down(Align::Min)
                } else {
                    Layout::left_to_right(Align::Min)
                };
                ui.with_layout(layout, |ui| {
                    ui.spacing_mut().item_spacing = vec2(gap, gap);
                    for (side, _) in SIDES.into_iter().take(if double { 2 } else { 1 }) {
                        let drag = self.canvas(ui, side, &mut canvas_project, size);
                        if !editing_settings && drag.is_some() {
                            request = drag;
                        }
                    }
                });
            });
        if let Some(request) = request {
            self.apply(request);
        } else if p != self.preview.project {
            self.apply(json!({"op":"preview","project":p}));
        }
        let title = match &self.project_path {
            Some(path) => format!("{} — {APP_TITLE}", file_name(path)),
            None => APP_TITLE.into(),
        };
        if title != self.shown_title {
            ctx.send_viewport_cmd(ViewportCommand::Title(title.clone()));
            self.shown_title = title;
        }
        if self.pending_save {
            let delay = std::time::Duration::from_millis(650);
            if self.last_edit.elapsed() >= delay {
                self.save_autosave();
            } else {
                ctx.request_repaint_after(delay - self.last_edit.elapsed().min(delay));
            }
        }
    }

    fn on_exit(&mut self, _gl: Option<&eframe::glow::Context>) {
        self.save_autosave();
    }
}

/// Where the autosave lives and which project opens the first time.
/// The packaged app keeps both in `data/` beside the EXE so the folder is
/// self-contained; if that folder is read-only the autosave falls back to
/// LocalAppData. Source builds use LocalAppData and the bundled example.
fn data_paths(folder: &std::path::Path, assets: &std::path::Path) -> (PathBuf, PathBuf) {
    let fallback = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("KeychainStudio")
        .join("autosave.json");
    let data = folder.join("data");
    if !folder.join("engine").join("native-worker.mjs").is_file() {
        let example = assets.join("../../examples/keychain-hello.json");
        return (fallback, example);
    }
    let default_project = data.join("default-project.json");
    let probe = data.join(format!(".write-test-{}", std::process::id()));
    let writable = fs::create_dir_all(&data)
        .and_then(|_| fs::write(&probe, b""))
        .and_then(|_| fs::remove_file(&probe))
        .is_ok();
    let autosave = if writable {
        data.join("autosave.json")
    } else {
        fallback
    };
    (autosave, default_project)
}

pub fn run() -> Result<(), String> {
    let executable = std::env::current_exe().map_err(|e| e.to_string())?;
    let folder = executable.parent().ok_or("找不到程式資料夾")?;
    let bundled = folder.join("engine");
    let (assets, node) = if bundled.join("native-worker.mjs").is_file() {
        (bundled, folder.join("runtime/node.exe"))
    } else {
        (
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("web/keychain"),
            PathBuf::from("node.exe"),
        )
    };
    let mut worker = Worker::start(&assets, &node)?;
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    if args.len() == 3 && args[0] == "--export" {
        let project: Value =
            serde_json::from_slice(&fs::read(&args[1]).map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?;
        let preview: Preview = worker.call(json!({"op":"preview","project":project}))?;
        let bytes: Vec<u8> = worker.call(json!({"op":"export","project":preview.project}))?;
        return fs::write(&args[2], bytes).map_err(|e| e.to_string());
    }
    let font = fs::read(assets.join("fonts/NotoSansTC-Medium.ttf")).map_err(|e| e.to_string())?;
    let font_bold =
        fs::read(assets.join("fonts/NotoSansTC-Bold.ttf")).map_err(|e| e.to_string())?;
    let icon = image::load_from_memory_with_format(
        include_bytes!("../../assets/app.ico"),
        image::ImageFormat::Ico,
    )
    .map_err(|e| e.to_string())?
    .into_rgba8();
    let (width, height) = icon.dimensions();
    let viewport = ViewportBuilder::default()
        .with_title(APP_TITLE)
        .with_inner_size([1450., 960.])
        .with_min_inner_size([1100., 680.])
        .with_icon(IconData {
            rgba: icon.into_raw(),
            width,
            height,
        });
    let (autosave, default_project) = data_paths(folder, &assets);
    let app = App::new(worker, autosave, default_project)?;
    eframe::run_native(
        "鑰匙圈工作室",
        eframe::NativeOptions {
            viewport,
            ..Default::default()
        },
        Box::new(move |cc| {
            let mut fonts = FontDefinitions::default();
            fonts
                .font_data
                .insert("zh".into(), FontData::from_owned(font).into());
            fonts
                .font_data
                .insert("zh-bold".into(), FontData::from_owned(font_bold).into());
            // Noto Sans TC first so Latin digits and CJK share one voice.
            let proportional = fonts.families.entry(FontFamily::Proportional).or_default();
            proportional.insert(0, "zh".into());
            let mut bold_family = vec!["zh-bold".to_owned()];
            bold_family.extend(proportional.iter().cloned());
            fonts
                .families
                .entry(FontFamily::Monospace)
                .or_default()
                .push("zh".into());
            fonts.families.insert(bold(), bold_family);
            cc.egui_ctx.set_fonts(fonts);
            apply_theme(&cc.egui_ctx);
            Ok(Box::new(app))
        }),
    )
    .map_err(|e| e.to_string())
}
