# フェーズ4の画像素材を作る（クレスト・一人称の枠・怪人の模様）。すべて自作の図形
import json, math, os, sys, random
from PIL import Image, ImageDraw, ImageFilter

OUT = sys.argv[1]
DATA = sys.argv[2]
riders = json.load(open(f'{DATA}/riders.json', encoding='utf-8'))
os.makedirs(f'{OUT}/crests', exist_ok=True); os.makedirs(f'{OUT}/hud', exist_ok=True); os.makedirs(f'{OUT}/patterns', exist_ok=True)

def hexrgb(h, a=255):
    h = h.lstrip('#'); return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)
def poly_circle(cx, cy, r, n, rot=0):
    return [(cx + r * math.cos(rot + i * 2 * math.pi / n), cy + r * math.sin(rot + i * 2 * math.pi / n)) for i in range(n)]
def star(cx, cy, r1, r2, n=5, rot=-math.pi / 2):
    pts = []
    for i in range(n * 2):
        r = r1 if i % 2 == 0 else r2
        a = rot + i * math.pi / n
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts

S = 1024  # 大きく描いて縮める（ふちをなめらかに）
C = S // 2

def motif(d, rid, col, acc):
    W = 16
    if rid == 'homura':  # 炎
        for k, (dx, h, w) in enumerate([(0, 330, 150), (-120, 230, 100), (120, 230, 100)]):
            x = C + dx; y = C + 170
            d.polygon([(x - w, y), (x - w * 0.6, y - h * 0.5), (x, y - h), (x + w * 0.6, y - h * 0.5), (x + w, y), (x, y + 60)], fill=acc if k == 0 else col)
        d.polygon([(C - 60, C + 170), (C, C - 40), (C + 60, C + 170), (C, C + 210)], fill=(255, 255, 255, 230))
    elif rid == 'raiden':  # 稲妻
        d.polygon([(C + 40, C - 300), (C - 140, C + 30), (C - 10, C + 30), (C - 60, C + 300), (C + 150, C - 50), (C + 20, C - 50), (C + 90, C - 300)], fill=acc if acc[0] + acc[1] + acc[2] > 120 else (255, 255, 255, 255), outline=col, width=W)
    elif rid == 'hyourou':  # 雪の結晶と狼の耳
        for i in range(6):
            a = i * math.pi / 3
            x2, y2 = C + 280 * math.cos(a), C + 280 * math.sin(a)
            d.line([(C, C), (x2, y2)], fill=acc, width=36)
            for f in (0.45, 0.7):
                bx, by = C + 280 * f * math.cos(a), C + 280 * f * math.sin(a)
                for s in (-1, 1):
                    d.line([(bx, by), (bx + 90 * math.cos(a + s * 0.8), by + 90 * math.sin(a + s * 0.8))], fill=acc, width=24)
        d.polygon(poly_circle(C, C, 80, 6, math.pi / 6), fill=col)
    elif rid == 'shippuu':  # 大鷲の翼
        for s in (-1, 1):
            pts = [(C, C + 40)]
            for i in range(5):
                pts.append((C + s * (90 + i * 55), C - 220 + i * 60))
                pts.append((C + s * (70 + i * 55), C - 120 + i * 60))
            pts.append((C + s * 40, C + 160))
            d.polygon(pts, fill=acc, outline=col, width=10)
        d.polygon([(C - 50, C - 120), (C + 50, C - 120), (C, C + 220)], fill=col)
    elif rid == 'tekki':  # カブトの角
        d.polygon([(C - 40, C + 200), (C - 70, C - 40), (C - 20, C - 300), (C + 40, C - 180), (C + 140, C - 260), (C + 70, C - 60), (C + 40, C + 200)], fill=acc, outline=(30, 30, 30, 255), width=12)
        d.ellipse([C - 170, C + 40, C + 170, C + 290], fill=col, outline=(30, 30, 30, 255), width=12)
        d.line([(C, C + 40), (C, C + 290)], fill=(30, 30, 30, 255), width=12)
    elif rid == 'oboro':  # 狐の面
        d.polygon([(C - 230, C - 260), (C - 80, C - 110), (C - 180, C - 40)], fill=acc)
        d.polygon([(C + 230, C - 260), (C + 80, C - 110), (C + 180, C - 40)], fill=acc)
        d.polygon([(C - 200, C - 120), (C + 200, C - 120), (C + 120, C + 120), (C, C + 280), (C - 120, C + 120)], fill=(250, 250, 250, 255))
        for s in (-1, 1):
            d.polygon([(C + s * 40, C - 10), (C + s * 150, C - 60), (C + s * 130, C + 10)], fill=col)
        d.ellipse([C - 22, C + 200, C + 22, C + 240], fill=col)
    elif rid == 'soumei':  # 音の波と音符
        for i, r in enumerate([120, 200, 280]):
            d.arc([C - r - 60, C - r, C + r - 60, C + r], -50, 50, fill=acc, width=34)
        d.ellipse([C - 260, C + 60, C - 120, C + 170], fill=acc)
        d.line([(C - 130, C + 110), (C - 130, C - 200)], fill=acc, width=30)
        d.polygon([(C - 130, C - 200), (C - 40, C - 150), (C - 130, C - 110)], fill=acc)
    elif rid == 'gouga':  # 獅子のたてがみ
        d.polygon(star(C, C, 300, 190, 14, 0), fill=acc)
        d.ellipse([C - 170, C - 170, C + 170, C + 170], fill=col)
        for s in (-1, 1): d.polygon([(C + s * 40, C - 40), (C + s * 110, C - 70), (C + s * 100, C - 20)], fill=(255, 255, 255, 255))
        d.polygon([(C - 50, C + 40), (C + 50, C + 40), (C, C + 100)], fill=(40, 20, 10, 255))
    elif rid == 'seiun':  # 流れ星
        for i in range(3):
            d.line([(C - 300 + i * 40, C + 260 - i * 70), (C - 40, C + 40 - i * 20)], fill=acc[:3] + (200 - i * 50,), width=26 - i * 6)
        d.polygon(star(C + 40, C - 40, 240, 100), fill=acc, outline=col, width=12)
    elif rid == 'kokumei':  # 時計と環の大蛇
        d.ellipse([C - 260, C - 260, C + 260, C + 260], outline=acc, width=40)
        d.polygon([(C + 200, C - 200), (C + 290, C - 150), (C + 210, C - 110)], fill=acc)
        for i in range(12):
            a = i * math.pi / 6
            d.line([(C + 170 * math.cos(a), C + 170 * math.sin(a)), (C + 210 * math.cos(a), C + 210 * math.sin(a))], fill=acc, width=16)
        d.line([(C, C), (C, C - 150)], fill=acc, width=26)
        d.line([(C, C), (C + 110, C + 40)], fill=acc, width=20)
        d.ellipse([C - 26, C - 26, C + 26, C + 26], fill=acc)

def crest(r):
    col = hexrgb(r['color']); acc = hexrgb(r['accent'])
    if sum(acc[:3]) < 150: acc = (255, 255, 255, 255)
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # 外側の輪（10の刻み）と内側の六角形
    d.ellipse([40, 40, S - 40, S - 40], outline=col, width=44)
    d.ellipse([90, 90, S - 90, S - 90], outline=acc, width=14)
    for i in range(10):
        a = i * 2 * math.pi / 10 - math.pi / 2
        d.polygon(poly_circle(C + 470 * math.cos(a), C + 470 * math.sin(a), 30, 4, a), fill=acc)
    d.polygon(poly_circle(C, C, 400, 6, -math.pi / 2), fill=col[:3] + (60,), outline=col, width=12)
    motif(d, r['id'], col, acc)
    glow = img.filter(ImageFilter.GaussianBlur(14))
    out = Image.alpha_composite(glow, img).resize((512, 512), Image.LANCZOS)
    out.save(f"{OUT}/crests/{r['id']}.png")
    return out

def frame_base(col, acc):
    W, H = 1280, 720
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    mask = Image.new('L', (W, H), 0)
    md = ImageDraw.Draw(mask)
    # マスクの内側から見た形：中央は見えて、ふちが暗い
    md.rectangle([0, 0, W, H], fill=200)
    md.ellipse([-60, 40, W + 60, H - 40], fill=0)
    mask = mask.filter(ImageFilter.GaussianBlur(40))
    dark = Image.new('RGBA', (W, H), (8, 10, 16, 255)); dark.putalpha(mask)
    img = Image.alpha_composite(img, dark)
    d = ImageDraw.Draw(img)
    d.arc([-40, 60, W + 40, H - 60], 195, 345, fill=col, width=6)
    d.arc([-40, 60, W + 40, H - 60], 15, 165, fill=col, width=6)
    return img, d

def rider_frame(r):
    col = hexrgb(r['color']); acc = hexrgb(r['accent'])
    if sum(acc[:3]) < 150: acc = (255, 255, 255, 255)
    img, d = frame_base(col, acc)
    W, H = img.size
    rid = r['id']
    rnd = random.Random(rid)
    if rid == 'homura':
        for x in range(0, W, 60):
            h = rnd.randint(30, 90)
            d.polygon([(x, H), (x + 30, H - h), (x + 60, H)], fill=col[:3] + (180,))
    elif rid == 'raiden':
        for s in (0, 1):
            x0 = 60 if s == 0 else W - 60
            pts = [(x0, 120)] + [(x0 + (rnd.randint(-30, 30)), 120 + i * 60) for i in range(1, 9)]
            d.line(pts, fill=col[:3] + (220,), width=8)
    elif rid == 'tekki':
        for i in range(1, 6):
            d.arc([W - 260, H - 260, W - 260 + 2 * 22 * i * 2, H - 260 + 2 * 22 * i * 2], 180, 270, fill=acc[:3] + (160,), width=3)
        for x in range(0, W, 80): d.line([(x, 0), (x, 30)], fill=acc[:3] + (120,), width=2)
    elif rid == 'hyourou':
        for _ in range(14):
            x, y = rnd.choice([rnd.randint(0, 200), rnd.randint(W - 200, W)]), rnd.randint(0, H)
            for i in range(6):
                a = i * math.pi / 3
                d.line([(x, y), (x + 18 * math.cos(a), y + 18 * math.sin(a))], fill=acc[:3] + (170,), width=3)
    elif rid == 'shippuu':
        for i in range(6):
            y = 80 + i * 100
            d.arc([-200, y - 40, 260, y + 40], 300, 30, fill=acc[:3] + (150,), width=5)
            d.arc([W - 260, y - 40, W + 200, y + 40], 150, 240, fill=acc[:3] + (150,), width=5)
    elif rid == 'oboro':
        d.polygon([(0, 0), (260, 0), (0, 200)], fill=col[:3] + (200,)); d.polygon([(W, 0), (W - 260, 0), (W, 200)], fill=col[:3] + (200,))
    elif rid == 'soumei':
        for i in range(5):
            y = 140 + i * 110
            d.line([(20, y), (160, y)], fill=acc[:3] + (150,), width=3); d.line([(W - 160, y), (W - 20, y)], fill=acc[:3] + (150,), width=3)
    elif rid == 'gouga':
        for i in range(16):
            a = math.pi + i * math.pi / 15
            d.line([(W / 2 + 700 * math.cos(a), H + 100 + 500 * math.sin(a)), (W / 2 + 820 * math.cos(a), H + 100 + 600 * math.sin(a))], fill=acc[:3] + (170,), width=14)
    elif rid == 'seiun':
        for _ in range(40):
            x, y = rnd.choice([rnd.randint(0, 220), rnd.randint(W - 220, W)]), rnd.randint(0, H)
            rr = rnd.randint(1, 4); d.ellipse([x - rr, y - rr, x + rr, y + rr], fill=(255, 255, 255, rnd.randint(120, 255)))
    elif rid == 'kokumei':
        for i in range(60):
            a = i * 2 * math.pi / 60
            r1 = 330 if i % 5 else 300
            d.line([(W / 2 + 680 * math.cos(a) * 1.0, H / 2 + r1 * math.sin(a) * 1.05), (W / 2 + 720 * math.cos(a), H / 2 + 360 * math.sin(a))], fill=acc[:3] + (130,), width=3)
    img.save(f"{OUT}/hud/rider_{rid}.png")

def tribe_frame(tribe):
    colors = {'east': ('#b71c1c', '#fff8e1'), 'west': ('#880e4f', '#ff1744'), 'north': ('#4fc3f7', '#e1f5fe'), 'south': ('#ffb300', '#fff59d')}
    col, acc = (hexrgb(c) for c in colors[tribe])
    img, d = frame_base(col, acc)
    W, H = img.size
    rnd = random.Random(tribe)
    if tribe == 'east':  # 御札
        for (x, y, a) in [(40, 30, -12), (W - 120, 30, 12), (40, H - 260, 8), (W - 120, H - 260, -8)]:
            tag = Image.new('RGBA', (80, 230), (0, 0, 0, 0)); td = ImageDraw.Draw(tag)
            td.rectangle([0, 0, 79, 229], fill=acc[:3] + (230,), outline=col, width=4)
            for k in range(4): td.rectangle([30, 25 + k * 48, 50, 55 + k * 48], fill=col)
            img.alpha_composite(tag.rotate(a, expand=True), (x, y))
    elif tribe == 'west':  # 血のしずく
        for x in range(30, W, 70):
            if 260 < x < W - 260: continue
            h = rnd.randint(40, 160)
            d.rectangle([x, 0, x + 14, h], fill=acc[:3] + (200,)); d.ellipse([x - 6, h - 10, x + 20, h + 20], fill=acc[:3] + (200,))
    elif tribe == 'north':  # 氷のひび
        for _ in range(10):
            x, y = rnd.choice([0, W]), rnd.randint(0, H)
            pts = [(x, y)]
            for k in range(6):
                x += rnd.randint(30, 70) * (1 if x < W / 2 else -1); y += rnd.randint(-50, 50); pts.append((x, y))
            d.line(pts, fill=acc[:3] + (200,), width=3)
    elif tribe == 'south':  # 金と砂
        d.rectangle([0, 0, W, 18], fill=col[:3] + (220,)); d.rectangle([0, H - 18, W, H], fill=col[:3] + (220,))
        for x in range(0, W, 36):
            d.polygon([(x, 18), (x + 18, 40), (x + 36, 18)], fill=acc[:3] + (200,)); d.polygon([(x, H - 18), (x + 18, H - 40), (x + 36, H - 18)], fill=acc[:3] + (200,))
    img.save(f'{OUT}/hud/tribe_{tribe}.png')

def patterns():
    N = 256
    img = Image.new('RGBA', (N, N), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    for k in range(-N, N * 2, 48): d.polygon([(k, 0), (k + 22, 0), (k + 22 + N, N), (k + N, N)], fill=(255, 255, 255, 255))
    img.save(f'{OUT}/patterns/stripes.png')
    img = Image.new('RGBA', (N, N), (0, 0, 0, 0)); d = ImageDraw.Draw(img); rnd = random.Random(7)
    for _ in range(22):
        x, y, r = rnd.randint(0, N), rnd.randint(0, N), rnd.randint(8, 22)
        for ox in (-N, 0, N):
            for oy in (-N, 0, N): d.ellipse([x + ox - r, y + oy - r, x + ox + r, y + oy + r], fill=(255, 255, 255, 255))
    img.save(f'{OUT}/patterns/spots.png')
    img = Image.new('RGBA', (N, N), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    for k in range(4):
        y = 32 + k * 64
        pts = [(x, y + 18 * math.sin(x / N * 2 * math.pi * 2 + k)) for x in range(0, N + 1, 8)]
        d.line(pts, fill=(255, 255, 255, 255), width=6)
    img = Image.alpha_composite(img.filter(ImageFilter.GaussianBlur(4)), img)
    img.save(f'{OUT}/patterns/glowlines.png')

crests = [crest(r) for r in riders]
for r in riders: rider_frame(r)
for t in ['east', 'west', 'north', 'south']: tribe_frame(t)
patterns()
# 確認用の一覧画像（ゲームでは使わない）
sheet = Image.new('RGBA', (5 * 260, 2 * 290), (24, 30, 44, 255)); sd = ImageDraw.Draw(sheet)
for i, (r, c) in enumerate(zip(riders, crests)):
    x, y = (i % 5) * 260, (i // 5) * 290
    sheet.alpha_composite(c.resize((240, 240), Image.LANCZOS), (x + 10, y + 10))
sheet.save(f'{OUT}/../crest-sheet-preview.png')
print('ok')
