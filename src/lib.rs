use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    io::{Cursor, Write},
    path::Path,
};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Project {
    pub schema_version: u32,
    pub name: String,
    pub units: String,
    pub surface_tolerance_mm: f64,
    pub palette: Vec<String>,
    pub objects: Vec<Object>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Object {
    pub id: String,
    pub name: String,
    pub shape: Shape,
    pub position: [f64; 3],
    pub size: [f64; 3],
    pub rotation: [f64; 3],
    pub filament: usize,
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Shape {
    Box,
    Cylinder,
    Sphere,
    Cone,
}
impl Default for Project {
    fn default() -> Self {
        Self {
            schema_version: 1,
            name: "Untitled project".into(),
            units: "mm".into(),
            surface_tolerance_mm: 0.08,
            palette: vec![
                "#E87945".into(),
                "#4BA69D".into(),
                "#E9C46A".into(),
                "#6389D5".into(),
            ],
            objects: vec![],
        }
    }
}
impl Project {
    pub fn validate(&self) -> Result<(), String> {
        if self.schema_version != 1 || self.units != "mm" {
            return Err("Expected schema_version=1 and units=mm".into());
        }
        if self.name.trim().is_empty() || self.name.len() > 256 {
            return Err("Project name must contain 1–256 bytes".into());
        }
        if !self.surface_tolerance_mm.is_finite()
            || !(0.01..=1.0).contains(&self.surface_tolerance_mm)
        {
            return Err("Surface tolerance must be 0.01–1 mm".into());
        }
        if self.palette.is_empty()
            || self.palette.len() > 16
            || self.palette.iter().any(|c| {
                c.len() != 7
                    || !c.starts_with('#')
                    || !c[1..].bytes().all(|b| b.is_ascii_hexdigit())
            })
        {
            return Err("Use 1–16 #RRGGBB filament colors".into());
        }
        if self.objects.len() > 500 {
            return Err("Maximum 500 objects".into());
        }
        let mut ids = HashSet::new();
        for o in &self.objects {
            if o.id.is_empty() || !ids.insert(&o.id) {
                return Err("Object IDs must be nonempty and unique".into());
            }
            if o.filament >= self.palette.len() {
                return Err(format!("{}: invalid filament index", o.id));
            }
            if o.size
                .iter()
                .any(|x| !x.is_finite() || !(0.1..=1000.).contains(x))
                || o.position
                    .iter()
                    .any(|x| !x.is_finite() || x.abs() > 10000.)
                || o.rotation
                    .iter()
                    .any(|x| !x.is_finite() || x.abs() > 36000.)
            {
                return Err(format!("{}: invalid dimensions or transform", o.id));
            }
        }
        Ok(())
    }
    pub fn read(path: &Path) -> Result<Self, String> {
        let p: Self = serde_json::from_slice(&std::fs::read(path).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
        p.validate()?;
        Ok(p)
    }
}
#[derive(Default, Debug)]
pub struct Mesh {
    pub vertices: Vec<[f64; 3]>,
    pub triangles: Vec<[usize; 3]>,
}
fn sub(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
impl Mesh {
    // Quantized welding; also removes collapsed faces. Shape generators emit outward winding.
    fn optimize(&mut self) {
        let mut map = HashMap::new();
        let mut vertices = vec![];
        let mut remap = vec![];
        for v in &self.vertices {
            let key = v.map(|x| (x * 1e8).round() as i64);
            let id = *map.entry(key).or_insert_with(|| {
                vertices.push(*v);
                vertices.len() - 1
            });
            remap.push(id);
        }
        let mut seen = HashSet::new();
        self.triangles = self
            .triangles
            .iter()
            .filter_map(|f| {
                let f = f.map(|i| remap[i]);
                let n = cross(
                    sub(vertices[f[1]], vertices[f[0]]),
                    sub(vertices[f[2]], vertices[f[0]]),
                );
                let mut key = f;
                key.sort();
                if n.iter().map(|x| x * x).sum::<f64>() > 1e-20 && seen.insert(key) {
                    Some(f)
                } else {
                    None
                }
            })
            .collect();
        self.vertices = vertices;
    }
}
pub fn mesh(o: &Object, tolerance: f64) -> Mesh {
    let mut m = Mesh::default();
    let radius = o.size.into_iter().fold(0.0_f64, f64::max) / 2.;
    let n = ((std::f64::consts::PI / (1. - (tolerance / radius).min(1.)).acos()).ceil() as usize)
        .clamp(12, 512);
    match o.shape {
        Shape::Box => {
            m.vertices = vec![
                [-0.5, -0.5, -0.5],
                [0.5, -0.5, -0.5],
                [0.5, 0.5, -0.5],
                [-0.5, 0.5, -0.5],
                [-0.5, -0.5, 0.5],
                [0.5, -0.5, 0.5],
                [0.5, 0.5, 0.5],
                [-0.5, 0.5, 0.5],
            ];
            m.triangles = vec![
                [0, 2, 1],
                [0, 3, 2],
                [4, 5, 6],
                [4, 6, 7],
                [0, 1, 5],
                [0, 5, 4],
                [1, 2, 6],
                [1, 6, 5],
                [2, 3, 7],
                [2, 7, 6],
                [3, 0, 4],
                [3, 4, 7],
            ];
        }
        Shape::Cylinder | Shape::Cone => {
            for z in [-0.5, 0.5] {
                for i in 0..n {
                    let a = i as f64 * std::f64::consts::TAU / n as f64;
                    let r = if matches!(o.shape, Shape::Cone) && z > 0. {
                        0.
                    } else {
                        0.5
                    };
                    m.vertices.push([r * a.cos(), r * a.sin(), z]);
                }
            }
            m.vertices.extend([[0., 0., -0.5], [0., 0., 0.5]]);
            for i in 0..n {
                let j = (i + 1) % n;
                m.triangles.extend([
                    [i, j, n + j],
                    [i, n + j, n + i],
                    [2 * n, j, i],
                    [2 * n + 1, n + i, n + j],
                ]);
            }
        }
        Shape::Sphere => {
            let rows = n.div_ceil(2);
            for j in 0..=rows {
                let p = j as f64 * std::f64::consts::PI / rows as f64;
                for i in 0..n {
                    let a = i as f64 * std::f64::consts::TAU / n as f64;
                    m.vertices.push([
                        0.5 * p.sin() * a.cos(),
                        0.5 * p.sin() * a.sin(),
                        0.5 * p.cos(),
                    ]);
                }
            }
            for j in 0..rows {
                for i in 0..n {
                    let a = j * n + i;
                    let b = j * n + (i + 1) % n;
                    m.triangles.extend([[a, a + n, b], [b, a + n, b + n]]);
                }
            }
        }
    }
    for v in &mut m.vertices {
        for (i, x) in v.iter_mut().enumerate() {
            *x *= o.size[i];
        }
        for axis in 0..3 {
            let (s, c) = o.rotation[axis].to_radians().sin_cos();
            let a = (axis + 1) % 3;
            let b = (axis + 2) % 3;
            let x = c * v[a] - s * v[b];
            v[b] = s * v[a] + c * v[b];
            v[a] = x;
        }
        for (i, x) in v.iter_mut().enumerate() {
            *x += o.position[i];
        }
    }
    m.optimize();
    m
}
fn xml(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}
pub fn export_3mf(p: &Project) -> Result<Vec<u8>, String> {
    p.validate()?;
    if p.objects.is_empty() {
        return Err("Add at least one object before exporting".into());
    }
    // Bambu's importer gates native filament configuration on this Application prefix.
    // Preserve the real generator separately; this is a compatibility dialect marker.
    let mut model=String::from("<?xml version=\"1.0\" encoding=\"UTF-8\"?><model unit=\"millimeter\" xml:lang=\"en-US\" xmlns=\"http://schemas.microsoft.com/3dmanufacturing/core/2015/02\"><metadata name=\"Application\">BambuStudio-2.0.0</metadata><metadata name=\"BlockStudio:Generator\">Block Studio 0.1.0</metadata><metadata name=\"BambuStudio:3mfVersion\">1</metadata><resources><basematerials id=\"1\">");
    for (i, c) in p.palette.iter().enumerate() {
        model += &format!(
            "<base name=\"Filament {}\" displaycolor=\"{}FF\"/>",
            i + 1,
            c
        );
    }
    model += "</basematerials>";
    let assembly = p.objects.len() + 2;
    let mut minimum = [f64::INFINITY; 3];
    let mut settings=format!("<?xml version=\"1.0\"?><config><object id=\"{assembly}\"><metadata key=\"name\" value=\"{}\"/><metadata key=\"extruder\" value=\"1\"/>",xml(&p.name));
    for (i, o) in p.objects.iter().enumerate() {
        let id = i + 2;
        let m = mesh(o, p.surface_tolerance_mm);
        model+=&format!("<object id=\"{id}\" type=\"model\" name=\"{}\" pid=\"1\" pindex=\"{}\"><mesh><vertices>",xml(&o.name),o.filament);
        for v in m.vertices {
            for axis in 0..3 {
                minimum[axis] = minimum[axis].min(v[axis]);
            }
            model += &format!(
                "<vertex x=\"{:.8}\" y=\"{:.8}\" z=\"{:.8}\"/>",
                v[0], v[1], v[2]
            );
        }
        model += "</vertices><triangles>";
        for f in m.triangles {
            model += &format!(
                "<triangle v1=\"{}\" v2=\"{}\" v3=\"{}\"/>",
                f[0], f[1], f[2]
            );
        }
        model += "</triangles></mesh></object>";
        settings+=&format!("<part id=\"{id}\" subtype=\"normal_part\"><metadata key=\"name\" value=\"{}\"/><metadata key=\"extruder\" value=\"{}\"/></part>",xml(&o.name),o.filament+1);
    }
    model += &format!(
        "<object id=\"{assembly}\" type=\"model\" name=\"{}\"><components>",
        xml(&p.name)
    );
    for i in 0..p.objects.len() {
        model += &format!("<component objectid=\"{}\"/>", i + 2);
    }
    // Move the assembly into positive plate coordinates without changing relative positions.
    model += &format!(
        "</components></object></resources><build><item objectid=\"{assembly}\" transform=\"1 0 0 0 1 0 0 0 1 {:.8} {:.8} {:.8}\" printable=\"1\"/></build></model>",
        10.0 - minimum[0], 10.0 - minimum[1], -minimum[2].min(0.0)
    );
    settings += &format!("</object><plate><metadata key=\"plater_id\" value=\"1\"/><metadata key=\"plater_name\" value=\"{}\"/><metadata key=\"locked\" value=\"false\"/><model_instance><metadata key=\"object_id\" value=\"{assembly}\"/><metadata key=\"instance_id\" value=\"0\"/><metadata key=\"identify_id\" value=\"1\"/></model_instance></plate></config>", xml(&p.name));
    let project_settings = serde_json::json!({"filament_colour":p.palette,"filament_type":vec!["PLA";p.palette.len()],"filament_settings_id":vec!["Generic PLA";p.palette.len()]});
    let entries=[("[Content_Types].xml",String::from("<?xml version=\"1.0\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"model\" ContentType=\"application/vnd.ms-package.3dmanufacturing-3dmodel+xml\"/><Default Extension=\"config\" ContentType=\"application/octet-stream\"/></Types>")),("_rels/.rels",String::from("<?xml version=\"1.0\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Target=\"/3D/3dmodel.model\" Id=\"rel-1\" Type=\"http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel\"/></Relationships>")),("3D/3dmodel.model",model),("Metadata/model_settings.config",settings),("Metadata/project_settings.config",project_settings.to_string())];
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, data) in entries {
        zip.start_file(
            name,
            zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Deflated),
        )
        .map_err(|e| e.to_string())?;
        zip.write_all(data.as_bytes()).map_err(|e| e.to_string())?;
    }
    Ok(zip.finish().map_err(|e| e.to_string())?.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn object(shape: Shape) -> Object {
        Object {
            id: "a".into(),
            name: "A & B".into(),
            shape,
            position: [10., 20., 15.],
            size: [20., 30., 30.],
            rotation: [13., 25., 39.],
            filament: 0,
        }
    }
    #[test]
    fn primitives_are_closed_outward_manifolds() {
        for shape in [Shape::Box, Shape::Cylinder, Shape::Cone, Shape::Sphere] {
            let m = mesh(&object(shape), 0.08);
            let mut edges = HashMap::new();
            let mut volume = 0.;
            for f in &m.triangles {
                for i in 0..3 {
                    let a = f[i];
                    let b = f[(i + 1) % 3];
                    let e = edges.entry((a.min(b), a.max(b))).or_insert((0, 0));
                    e.0 += 1;
                    e.1 += if a < b { 1 } else { -1 };
                }
                let a = m.vertices[f[0]];
                let n = cross(m.vertices[f[1]], m.vertices[f[2]]);
                volume += a.iter().zip(n).map(|(a, b)| a * b).sum::<f64>() / 6.;
            }
            assert!(edges.values().all(|e| *e == (2, 0)), "{shape:?}");
            assert!(volume > 0., "{shape:?}");
        }
    }
    #[test]
    fn finer_tolerance_adds_detail() {
        let o = object(Shape::Sphere);
        assert!(mesh(&o, 0.01).triangles.len() > mesh(&o, 0.5).triangles.len());
    }
    #[test]
    fn validation_rejects_bad_filament_and_ids() {
        let mut p = Project::default();
        p.objects = vec![object(Shape::Box), object(Shape::Sphere)];
        assert!(p.validate().is_err());
        p.objects.pop();
        p.objects[0].filament = 9;
        assert!(p.validate().is_err());
    }
    #[test]
    fn archive_keeps_colors_and_parts() {
        let mut p = Project::default();
        p.objects.push(object(Shape::Box));
        let data = export_3mf(&p).unwrap();
        let mut z = zip::ZipArchive::new(Cursor::new(data)).unwrap();
        let mut s = String::new();
        use std::io::Read;
        z.by_name("3D/3dmodel.model")
            .unwrap()
            .read_to_string(&mut s)
            .unwrap();
        assert!(s.contains("#E87945FF"));
        assert!(s.contains("A &amp; B"));
        assert!(s.contains("<component objectid=\"2\"/>"));
    }
    #[test]
    fn bambu_dialect_preserves_sparse_filament_slots_without_printer_commands() {
        use std::io::Read;
        let mut p = Project::default();
        let mut a = object(Shape::Box);
        a.position = [-40., -20., 15.];
        let mut b = object(Shape::Cylinder);
        b.id = "b".into();
        b.filament = 3;
        p.objects = vec![a, b];
        let mut z = zip::ZipArchive::new(Cursor::new(export_3mf(&p).unwrap())).unwrap();
        let mut model = String::new();
        z.by_name("3D/3dmodel.model")
            .unwrap()
            .read_to_string(&mut model)
            .unwrap();
        assert!(model.contains("<metadata name=\"Application\">BambuStudio-"));
        assert!(model.contains("<metadata name=\"BlockStudio:Generator\">Block Studio"));
        assert!(model.contains("name=\"BambuStudio:3mfVersion\">1"));
        let mut parts = String::new();
        z.by_name("Metadata/model_settings.config")
            .unwrap()
            .read_to_string(&mut parts)
            .unwrap();
        assert!(parts.contains("<part id=\"2\" subtype=\"normal_part\">"));
        assert!(parts.contains("<part id=\"3\" subtype=\"normal_part\">"));
        assert!(parts.contains("key=\"extruder\" value=\"4\""));
        assert!(parts.contains("key=\"object_id\" value=\"4\""));
        let mut settings = String::new();
        z.by_name("Metadata/project_settings.config")
            .unwrap()
            .read_to_string(&mut settings)
            .unwrap();
        let settings: serde_json::Value = serde_json::from_str(&settings).unwrap();
        assert_eq!(settings["filament_colour"][3], p.palette[3]);
        assert!(settings.get("machine_start_gcode").is_none());
        assert!(settings.get("printer_settings_id").is_none());
        assert!(!z.file_names().any(|n| n.ends_with(".gcode")));
    }
}
