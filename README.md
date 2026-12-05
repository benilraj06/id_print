# PrintMyId

An installable, offline web app (PWA) that prints Indian government IDs and other cards at **their real size**. For example, a PAN card comes out at 85.6 × 54 mm on A4 paper, and the rest of the sheet stays blank.

Photos and scans of any resolution work. The app resizes the image to the card's real size, so a 1920 × 1080 photo of a PAN card prints at exactly 85.6 × 54 mm.

## Features

- **Ready-made sizes:** Aadhaar (PVC), PAN, Driving Licence (smart card and old ID-2), Voter ID / EPIC, Vehicle RC, Ayushman Bharat (PM-JAY), ABHA, e-Shram, UDID / senior citizen card, passport data page and open spread, passport and visa photos, and debit/credit, ID and business cards.
- **Custom size:** type any width × height in mm, cm or inches.
- **Crop and straighten:** drag the 4 corners onto the card. Photos taken at an angle are straightened, and a magnifier helps you place corners exactly. You can rotate the image and adjust brightness, contrast or switch to black & white.
- **Front and back:** print the back beside or below the front, with any number of copies. You can mix several IDs on one sheet, and extra pages are added when needed.
- **Photo sheets:** "Fill page" repeats a photo in a grid to use the whole sheet of photo paper. An optional white border can go outside the photo (the photo keeps its exact size) or inside it (the total keeps its size). The app shows how many fit, and suggests a better orientation or smaller margins when more would fit.
- **Paper:** A4, Letter, Legal, A5, A6, A3, photo paper (3R, 4R, 5R, 6R, 8R) or a custom size, in portrait or landscape. Set the margin, the gap between cards and the position (top-left, top-centre or centre). Dashed cutting guides and rounded card corners are optional.
- **Output:** print directly, or download an exact-size **PDF** or **PNG** (300–600 DPI). On phones you can also share the PDF.
- **Printer calibration:** print a test page, measure the 100 mm lines and enter what you measured. The app then corrects printers that print slightly too big or too small.
- Shows a warning when an image's resolution is too low for a sharp print.
- **Themes:** System (follows the device), Light or Dark, switched from the header. The choice is remembered.
- **Private:** there is no backend. Everything runs in the browser and nothing is uploaded. A strict Content-Security-Policy blocks connections to other servers. It works offline once it is installed.

## Run locally

It is a static site with no build step. Serve the folder with any static server:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. The landing page is at `/` and the app itself is at `/app.html`. Service workers (needed for install and offline use) only work on `localhost` or HTTPS.

## Deploy

Upload the folder to any static host, such as GitHub Pages, Netlify or Cloudflare Pages. All paths are relative, so it also works from a sub-path like `/id_print/`.

## Printing tips

In the print dialog, set **Scale: 100% / Actual size** (not "Fit to page") and **Margins: None**.

## Structure

| File | Purpose |
| --- | --- |
| `index.html`, `css/landing.css`, `js/landing.js` | Landing page (features, privacy, FAQ) |
| `app.html`, `css/styles.css` | The app UI and print styles |
| `js/app.js` | State, UI, printing, export |
| `js/presets.js` | Card and paper dimensions |
| `js/layout.js` | Packs cards onto pages |
| `js/cropper.js` | Corner/crop editor |
| `js/warp.js` | Perspective correction (homography + bilinear sampling) |
| `js/pdf.js` | Small dependency-free PDF writer |
| `js/theme.js` | System / light / dark theme switcher |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA files |
