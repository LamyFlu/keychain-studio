"""Verify topology and vertical geometry of files produced by qa-keychain.cjs."""
from collections import Counter
from pathlib import Path
from zipfile import ZipFile
import xml.etree.ElementTree as ET

NS = {'c': 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02'}
for filename in ('keychain-test-inlay.3mf', 'keychain-test-double.3mf'):
    with ZipFile(Path(filename)) as z:
        assert z.testzip() is None
        assert not any(x.lower().endswith('.gcode') for x in z.namelist())
        root = ET.fromstring(z.read('3D/Objects/object_1.model'))
        objects = root.findall('./c:resources/c:object[c:mesh]', NS)
        assert len(objects) == 2
        by_name = {}
        for obj in objects:
            vs = [tuple(float(v.get(k)) for k in 'xyz') for v in obj.findall('./c:mesh/c:vertices/c:vertex', NS)]
            fs = [tuple(int(t.get(k)) for k in ('v1','v2','v3')) for t in obj.findall('./c:mesh/c:triangles/c:triangle', NS)]
            edges = Counter(tuple(sorted((face[i], face[(i+1)%3]))) for face in fs for i in range(3))
            assert all(n == 2 for n in edges.values()), f'{filename}: {obj.get("name")} open or non-manifold'
            assert all(len(set(face)) == 3 and all(0 <= i < len(vs) for i in face) for face in fs)
            by_name[obj.get('name')] = (vs,fs)
        base = by_name['底板'][0]
        glyphs = [v for name, mesh in by_name.items() if name.startswith('文字 ') for v in mesh[0]]
        assert min(v[2] for v in base) == 0
        assert abs(max(v[2] for v in base)-3.6) < 1e-4
        z_values = [v[2] for v in glyphs]
        if 'inlay' in filename:
            # Single-sided flush text is exported face down, lettering on the bed.
            assert abs(min(z_values))<1e-4 and abs(max(z_values)-0.8)<1e-4
        else:
            assert abs(min(z_values))<1e-4 and abs(max(z_values)-4.0)<1e-4
            assert any(abs(v-0.8)<1e-4 for v in z_values)
            assert any(abs(v-3.6)<1e-4 for v in z_values)
        assert b'key="extruder" value="2"' in z.read('Metadata/model_settings.config')
        for image in ('plate_1.png', 'plate_1_small.png', 'plate_no_light_1.png', 'top_1.png', 'pick_1.png'):
            assert z.read('Metadata/' + image).startswith(b'\x89PNG'), image
        print(filename, 'closed meshes:', ', '.join(f'{k}={len(v[1])} triangles' for k,v in by_name.items()), 'text Z:', min(z_values), max(z_values))
