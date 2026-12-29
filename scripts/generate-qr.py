"""Generate table menu QR codes for the configured deployment URL."""
import os, sys
from pathlib import Path
from urllib.parse import urlencode, urlparse
from PIL import Image, ImageDraw
from reportlab.graphics.barcode.qr import QrCodeWidget

origin = os.environ.get("SITE_ORIGIN", "").rstrip("/")
parsed = urlparse(origin)
if parsed.scheme != "https" or not parsed.netloc or parsed.path or parsed.query or parsed.fragment or parsed.username:
    sys.exit("SITE_ORIGIN must be a complete HTTPS origin, without a path or credentials.")
out = Path("web/qr")
out.mkdir(parents=True, exist_ok=True)
for branch in ("Baniyatar", "Samakhusi"):
    for table in range(1, 13):
        url = origin + "/?" + urlencode({"guest": "1", "branch": branch, "table": table})
        widget = QrCodeWidget(url)
        widget.qr.make()
        matrix = widget.qr.modules
        size, scale, quiet = len(matrix), 8, 4
        image = Image.new("RGB", ((size + 2 * quiet) * scale,) * 2, "white")
        draw = ImageDraw.Draw(image)
        for y, row in enumerate(matrix):
            for x, dark in enumerate(row):
                if dark:
                    draw.rectangle(((x+quiet)*scale,(y+quiet)*scale,(x+quiet+1)*scale-1,(y+quiet+1)*scale-1),fill="black")
        image.save(out / f"{branch.lower()}-{table}.png")
print("Generated 24 table codes.")
