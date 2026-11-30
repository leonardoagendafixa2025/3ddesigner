#!/usr/bin/env python3
"""Extrai somente os modelos ECMA (Cartão) do PLMPackLib-master para dist/ecma/."""
import json
import math
import re
from pathlib import Path

SRC_WEB = Path(
    r"C:\Users\Preimpressao-Primaco\OneDrive - PRIMACOR GRAFICA E EDITORA LTDA\Área de Trabalho\PLMPackLib-master\PLMPackLib-master\web"
)
OUT_DIR = Path(__file__).parent / "dist" / "ecma"
MOD_DIR = OUT_DIR / "modelos"
MOD_DIR.mkdir(parents=True, exist_ok=True)

ROOT_ECMA = Path(__file__).parent / "ecma"
ROOT_MOD_DIR = ROOT_ECMA / "modelos"
ROOT_MOD_DIR.mkdir(parents=True, exist_ok=True)

SCALE_DPI = 96.0 / 25.4


def parse_svg_dieline(svg_text: str):
    g_match = re.search(
        r'<g\s+transform="translate\(([-\d.]+),([-\d.]+)\)\s+scale\(1,-1\)\s*"',
        svg_text,
    )
    tx = float(g_match.group(1)) if g_match else 0.0
    segs = []

    for m in re.finditer(r"<line\b([^>]+)>", svg_text):
        attrs = m.group(1)
        st = re.search(r'ev-style="([^"]+)"', attrs)
        if not st:
            continue
        style = st.group(1)
        if "Cutting" not in style and "Creasing" not in style:
            continue
        t = "cut" if "Cutting" in style else "crease"
        x1 = re.search(r'x1="([^"]+)"', attrs)
        y1 = re.search(r'y1="([^"]+)"', attrs)
        x2 = re.search(r'x2="([^"]+)"', attrs)
        y2 = re.search(r'y2="([^"]+)"', attrs)
        if not (x1 and y1 and x2 and y2):
            continue
        segs.append([
            round((float(x1.group(1)) + tx) / SCALE_DPI, 3),
            round(float(y1.group(1)) / SCALE_DPI, 3),
            round((float(x2.group(1)) + tx) / SCALE_DPI, 3),
            round(float(y2.group(1)) / SCALE_DPI, 3),
            0 if t == "cut" else 1,
        ])

    for m in re.finditer(r"<path\b([^>]+)>", svg_text):
        attrs = m.group(1)
        dm = re.search(r'd="([^"]+)"', attrs)
        if not dm:
            continue
        st = re.search(r'ev-style="([^"]+)"', attrs)
        style = st.group(1) if st else ""
        if not style:
            if "rgb(255,0,0)" in attrs or "#ff0000" in attrs:
                style = "Cutting"
            elif "rgb(0,255,0)" in attrs or "#00ff00" in attrs:
                style = "Creasing"
        if "Cutting" not in style and "Creasing" not in style:
            continue
        t = 0 if "Cutting" in style else 1
        tokens = re.findall(r"[a-zA-Z]|[-+]?[0-9]*\.?[0-9]+(?:e[-+]?[0-9]+)?", dm.group(1))
        cx = cy = sx = sy = 0.0
        i = 0
        while i < len(tokens):
            cmd = tokens[i]
            if cmd.isalpha():
                i += 1
                if cmd in ("M", "m") and i + 1 < len(tokens):
                    nx, ny = float(tokens[i]), float(tokens[i + 1])
                    i += 2
                    cx = cx + nx if cmd == "m" else nx
                    cy = cy + ny if cmd == "m" else ny
                    sx, sy = cx, cy
                elif cmd in ("L", "l") and i + 1 < len(tokens):
                    nx, ny = float(tokens[i]), float(tokens[i + 1])
                    i += 2
                    tx2 = cx + nx if cmd == "l" else nx
                    ty2 = cy + ny if cmd == "l" else ny
                    segs.append([
                        round((cx + tx) / SCALE_DPI, 3),
                        round(cy / SCALE_DPI, 3),
                        round((tx2 + tx) / SCALE_DPI, 3),
                        round(ty2 / SCALE_DPI, 3),
                        t,
                    ])
                    cx, cy = tx2, ty2
                elif cmd in ("H", "h") and i < len(tokens):
                    nx = float(tokens[i])
                    i += 1
                    tx2 = cx + nx if cmd == "h" else nx
                    segs.append([
                        round((cx + tx) / SCALE_DPI, 3),
                        round(cy / SCALE_DPI, 3),
                        round((tx2 + tx) / SCALE_DPI, 3),
                        round(cy / SCALE_DPI, 3),
                        t,
                    ])
                    cx = tx2
                elif cmd in ("V", "v") and i < len(tokens):
                    ny = float(tokens[i])
                    i += 1
                    ty2 = cy + ny if cmd == "v" else ny
                    segs.append([
                        round((cx + tx) / SCALE_DPI, 3),
                        round(cy / SCALE_DPI, 3),
                        round((cx + tx) / SCALE_DPI, 3),
                        round(ty2 / SCALE_DPI, 3),
                        t,
                    ])
                    cy = ty2
                elif cmd in ("Z", "z"):
                    if abs(cx - sx) > 1e-3 or abs(cy - sy) > 1e-3:
                        segs.append([
                            round((cx + tx) / SCALE_DPI, 3),
                            round(cy / SCALE_DPI, 3),
                            round((sx + tx) / SCALE_DPI, 3),
                            round(sy / SCALE_DPI, 3),
                            t,
                        ])
                    cx, cy = sx, sy
                elif cmd in ("C", "c") and i + 5 < len(tokens):
                    # Aproxima curva cúbica por 4 segmentos
                    pts = [(cx, cy)]
                    x1, y1, x2, y2, x3, y3 = [float(tokens[i + k]) for k in range(6)]
                    i += 6
                    if cmd == "c":
                        x1, y1 = cx + x1, cy + y1
                        x2, y2 = cx + x2, cy + y2
                        x3, y3 = cx + x3, cy + y3
                    for step in range(1, 5):
                        u = step / 4.0
                        m1 = 1.0 - u
                        px = m1**3 * cx + 3 * m1**2 * u * x1 + 3 * m1 * u**2 * x2 + u**3 * x3
                        py = m1**3 * cy + 3 * m1**2 * u * y1 + 3 * m1 * u**2 * y2 + u**3 * y3
                        pts.append((px, py))
                    for a, b in zip(pts, pts[1:]):
                        segs.append([
                            round((a[0] + tx) / SCALE_DPI, 3),
                            round(a[1] / SCALE_DPI, 3),
                            round((b[0] + tx) / SCALE_DPI, 3),
                            round(b[1] / SCALE_DPI, 3),
                            t,
                        ])
                    cx, cy = x3, y3
                elif cmd in ("Q", "q") and i + 3 < len(tokens):
                    x1, y1, x2, y2 = [float(tokens[i + k]) for k in range(4)]
                    i += 4
                    if cmd == "q":
                        x1, y1 = cx + x1, cy + y1
                        x2, y2 = cx + x2, cy + y2
                    pts = [(cx, cy)]
                    for step in range(1, 5):
                        u = step / 4.0
                        m1 = 1.0 - u
                        pts.append((m1**2 * cx + 2 * m1 * u * x1 + u**2 * x2, m1**2 * cy + 2 * m1 * u * y1 + u**2 * y2))
                    for a, b in zip(pts, pts[1:]):
                        segs.append([round((a[0] + tx) / SCALE_DPI, 3), round(a[1] / SCALE_DPI, 3), round((b[0] + tx) / SCALE_DPI, 3), round(b[1] / SCALE_DPI, 3), t])
                    cx, cy = x2, y2
                elif cmd in ("A", "a") and i + 6 < len(tokens):
                    rx, ry, rot, laf, sf, x2, y2 = [float(tokens[i + k]) for k in range(7)]
                    i += 7
                    if cmd == "a":
                        x2, y2 = cx + x2, cy + y2
                    if rx <= 1e-6 or ry <= 1e-6:
                        segs.append([round((cx + tx) / SCALE_DPI, 3), round(cy / SCALE_DPI, 3), round((x2 + tx) / SCALE_DPI, 3), round(y2 / SCALE_DPI, 3), t])
                    else:
                        phi = math.radians(rot)
                        cp, sp = math.cos(phi), math.sin(phi)
                        dx2, dy2 = (cx - x2) / 2.0, (cy - y2) / 2.0
                        x1p = cp * dx2 + sp * dy2
                        y1p = -sp * dx2 + cp * dy2
                        lam = (x1p / rx) ** 2 + (y1p / ry) ** 2
                        if lam > 1.0:
                            s_lam = math.sqrt(lam)
                            rx *= s_lam
                            ry *= s_lam
                        num = max(0.0, rx**2 * ry**2 - rx**2 * y1p**2 - ry**2 * x1p**2)
                        den = rx**2 * y1p**2 + ry**2 * x1p**2
                        fac = math.sqrt(num / den) if den > 1e-12 else 0.0
                        if (laf != 0) == (sf != 0):
                            fac = -fac
                        cxp = fac * rx * y1p / ry
                        cyp = -fac * ry * x1p / rx
                        mx, my = (cx + x2) / 2.0, (cy + y2) / 2.0
                        acx = cp * cxp - sp * cyp + mx
                        acy = sp * cxp + cp * cyp + my
                        def vec_ang(ux, uy, vx, vy):
                            ang = math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
                            return ang
                        t1 = vec_ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
                        dt = vec_ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
                        if sf == 0 and dt > 0:
                            dt -= 2 * math.pi
                        elif sf != 0 and dt < 0:
                            dt += 2 * math.pi
                        pts = [(cx, cy)]
                        for step in range(1, 7):
                            ang = t1 + dt * (step / 6.0)
                            px = acx + cp * rx * math.cos(ang) - sp * ry * math.sin(ang)
                            py = acy + sp * rx * math.cos(ang) + cp * ry * math.sin(ang)
                            pts.append((px, py))
                        for a, b in zip(pts, pts[1:]):
                            segs.append([round((a[0] + tx) / SCALE_DPI, 3), round(a[1] / SCALE_DPI, 3), round((b[0] + tx) / SCALE_DPI, 3), round(b[1] / SCALE_DPI, 3), t])
                    cx, cy = x2, y2
            else:
                i += 1
    return segs


def normalize_segs(segs):
    if not segs:
        return [], 0, 0
    xs = [s[0] for s in segs] + [s[2] for s in segs]
    ys = [s[1] for s in segs] + [s[3] for s in segs]
    x0, y0 = min(xs), min(ys)
    y1 = max(ys)
    w, h = round(max(xs) - x0, 2), round(y1 - y0, 2)
    out = [[round(s[0] - x0, 3), round(y1 - s[1], 3), round(s[2] - x0, 3), round(y1 - s[3], 3), s[4]] for s in segs]
    return out, w, h


def fix_arc_angles(a, segs):
    """Corrige orientação de arcos semicirculares de tampas de ranhuras (euro-slots/pega)
    que foram cadastrados com ângulos invertidos apontando para dentro da ranhura."""
    a0, a1 = a.get("startAngle", 0), a.get("endAngle", 0)
    cx, cy, r = a.get("cx", 0), a.get("cy", 0), a.get("r", 0)
    if r <= 0 or a.get("type") != "cut":
        return a0, a1

    span = abs(a1 - a0)
    if not (170 <= span <= 190):
        return a0, a1

    rad0, rad1 = math.radians(a0), math.radians(a1)
    p0 = (cx + r * math.cos(rad0), cy + r * math.sin(rad0))
    p1 = (cx + r * math.cos(rad1), cy + r * math.sin(rad1))

    # 1. Corda vertical (tampa de ranhura horizontal)
    if abs(p0[0] - p1[0]) < 0.5:
        lines0, lines1 = [], []
        for s in segs:
            if s.get("type") != "cut":
                continue
            if math.hypot(s["x0"] - p0[0], s["y0"] - p0[1]) < 1.0:
                dx, dy = s["x1"] - s["x0"], s["y1"] - s["y0"]
                if abs(dy) < 0.15 * abs(dx) and abs(dx) > 1.0:
                    lines0.append(dx)
            elif math.hypot(s["x1"] - p0[0], s["y1"] - p0[1]) < 1.0:
                dx, dy = s["x0"] - s["x1"], s["y0"] - s["y1"]
                if abs(dy) < 0.15 * abs(dx) and abs(dx) > 1.0:
                    lines0.append(dx)

            if math.hypot(s["x0"] - p1[0], s["y0"] - p1[1]) < 1.0:
                dx, dy = s["x1"] - s["x0"], s["y1"] - s["y0"]
                if abs(dy) < 0.15 * abs(dx) and abs(dx) > 1.0:
                    lines1.append(dx)
            elif math.hypot(s["x1"] - p1[0], s["y1"] - p1[1]) < 1.0:
                dx, dy = s["x0"] - s["x1"], s["y0"] - s["y1"]
                if abs(dy) < 0.15 * abs(dx) and abs(dx) > 1.0:
                    lines1.append(dx)

        mid_ang = (a0 + a1) / 2.0
        cos_m = math.cos(math.radians(mid_ang))

        # Linhas horizontais estendem para a direita: tampa deve arquear para a esquerda (90 -> 270)
        if lines0 and lines1 and all(dx > 0 for dx in lines0) and all(dx > 0 for dx in lines1):
            if cos_m > 0:
                return 90.0, 270.0

        # Linhas horizontais estendem para a esquerda: tampa deve arquear para a direita (270 -> 450)
        if lines0 and lines1 and all(dx < 0 for dx in lines0) and all(dx < 0 for dx in lines1):
            if cos_m < 0:
                return 270.0, 450.0

    # 2. Corda horizontal (tampa de ranhura vertical)
    if abs(p0[1] - p1[1]) < 0.5:
        lines0, lines1 = [], []
        for s in segs:
            if s.get("type") != "cut":
                continue
            if math.hypot(s["x0"] - p0[0], s["y0"] - p0[1]) < 1.0:
                dx, dy = s["x1"] - s["x0"], s["y1"] - s["y0"]
                if abs(dx) < 0.15 * abs(dy) and abs(dy) > 1.0:
                    lines0.append(dy)
            elif math.hypot(s["x1"] - p0[0], s["y1"] - p0[1]) < 1.0:
                dx, dy = s["x0"] - s["x1"], s["y0"] - s["y1"]
                if abs(dx) < 0.15 * abs(dy) and abs(dy) > 1.0:
                    lines0.append(dy)

            if math.hypot(s["x0"] - p1[0], s["y0"] - p1[1]) < 1.0:
                dx, dy = s["x1"] - s["x0"], s["y1"] - s["y0"]
                if abs(dx) < 0.15 * abs(dy) and abs(dy) > 1.0:
                    lines1.append(dy)
            elif math.hypot(s["x1"] - p1[0], s["y1"] - p1[1]) < 1.0:
                dx, dy = s["x0"] - s["x1"], s["y0"] - s["y1"]
                if abs(dx) < 0.15 * abs(dy) and abs(dy) > 1.0:
                    lines1.append(dy)

        mid_ang = (a0 + a1) / 2.0
        sin_m = math.sin(math.radians(mid_ang))

        if lines0 and lines1 and all(dy > 0 for dy in lines0) and all(dy > 0 for dy in lines1):
            if sin_m > 0:
                return 180.0, 360.0

        if lines0 and lines1 and all(dy < 0 for dy in lines0) and all(dy < 0 for dy in lines1):
            if sin_m < 0:
                return 0.0, 180.0

    return a0, a1


def main():
    cat = json.loads((SRC_WEB / "src/engine/modelsCatalog.json").read_text(encoding="utf-8"))
    cs = json.loads((SRC_WEB / "src/engine/csharpModelsData.json").read_text(encoding="utf-8"))
    des = json.loads((SRC_WEB / "src/engine/desModelsData.json").read_text(encoding="utf-8"))

    ecma_items = [x for x in cat if x.get("category") == "ECMA"]
    catalogo = []

    for item in ecma_items:
        mid = item["id"]
        segs = []

        if mid in des and des[mid].get("geometry", {}).get("segments"):
            geom = des[mid]["geometry"]
            for s in geom["segments"]:
                t = 0 if s.get("type") == "cut" else 1 if s.get("type") == "crease" else -1
                if t >= 0:
                    segs.append([s["x0"], s["y0"], s["x1"], s["y1"], t])
            for a in geom.get("arcs") or []:
                t = 0 if a.get("type") == "cut" else 1 if a.get("type") == "crease" else -1
                if t >= 0 and a.get("r", 0) > 0:
                    ang0, ang1 = fix_arc_angles(a, geom.get("segments", []))
                    a0, a1 = math.radians(ang0), math.radians(ang1)
                    pts = [(a["cx"] + a["r"] * math.cos(a0 + (a1 - a0) * k / 6.0), a["cy"] + a["r"] * math.sin(a0 + (a1 - a0) * k / 6.0)) for k in range(7)]
                    for p0, p1 in zip(pts, pts[1:]):
                        segs.append([p0[0], p0[1], p1[0], p1[1], t])
        elif mid in cs and cs[mid].get("geometry", {}).get("segments"):
            geom = cs[mid]["geometry"]
            for s in geom["segments"]:
                t = 0 if s.get("type") == "cut" else 1 if s.get("type") == "crease" else -1
                if t >= 0:
                    segs.append([s["x0"], s["y0"], s["x1"], s["y1"], t])
            for a in geom.get("arcs") or []:
                t = 0 if a.get("type") == "cut" else 1 if a.get("type") == "crease" else -1
                if t >= 0 and a.get("r", 0) > 0:
                    ang0, ang1 = fix_arc_angles(a, geom.get("segments", []))
                    a0, a1 = math.radians(ang0), math.radians(ang1)
                    pts = [(a["cx"] + a["r"] * math.cos(a0 + (a1 - a0) * k / 6.0), a["cy"] + a["r"] * math.sin(a0 + (a1 - a0) * k / 6.0)) for k in range(7)]
                    for p0, p1 in zip(pts, pts[1:]):
                        segs.append([p0[0], p0[1], p1[0], p1[1], t])
        elif item.get("svgDieline"):
            svg_path = SRC_WEB / "public" / item["svgDieline"].lstrip("/")
            if svg_path.exists():
                segs = parse_svg_dieline(svg_path.read_text(encoding="utf-8", errors="ignore"))

        norm, w, h = normalize_segs(segs)
        if not norm:
            continue

        json_str = json.dumps({"w": w, "h": h, "s": norm}, separators=(",", ":"))
        (MOD_DIR / f"{mid}.json").write_text(json_str, encoding="utf-8")
        (ROOT_MOD_DIR / f"{mid}.json").write_text(json_str, encoding="utf-8")

        dp = item.get("defaultParams") or {}
        thumb_path = f"ecma/thumbs/{mid}.jpg"
        has_thumb = (ROOT_ECMA / "thumbs" / f"{mid}.jpg").exists() or (OUT_DIR / "thumbs" / f"{mid}.jpg").exists()
        entry = {
            "id": mid,
            "code": item.get("code", mid),
            "name": item.get("name", mid),
            "series": item.get("series", "ECMA"),
            "w": w,
            "h": h,
            "p": {
                "L": dp.get("L", 100),
                "W": dp.get("B", 60),
                "D": dp.get("H", 150),
                "th": dp.get("Ep", 0.5),
            },
        }
        if has_thumb:
            entry["thumb"] = thumb_path
        catalogo.append(entry)

    cat_json = json.dumps(catalogo, ensure_ascii=False, separators=(",", ":"))
    (OUT_DIR / "catalogo.json").write_text(cat_json, encoding="utf-8")
    (ROOT_ECMA / "catalogo.json").write_text(cat_json, encoding="utf-8")
    print(f"Extraidos {len(catalogo)} modelos ECMA para {OUT_DIR} e {ROOT_ECMA}")


if __name__ == "__main__":
    main()
