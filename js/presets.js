// All dimensions are in millimetres (width x height, landscape where applicable).
// Most Indian smart-card IDs follow ISO/IEC 7810 ID-1 (85.60 x 53.98 mm), the
// same size as a credit/debit card.

export const ID1 = { w: 85.6, h: 53.98 };

export const PRESET_GROUPS = [
  {
    label: 'Indian government IDs',
    presets: [
      { id: 'aadhaar', name: 'Aadhaar card (PVC)', ...ID1, radius: 3.18, back: true },
      { id: 'pan', name: 'PAN card', ...ID1, radius: 3.18, back: false },
      { id: 'dl', name: 'Driving Licence (smart card)', ...ID1, radius: 3.18, back: true },
      { id: 'voter', name: 'Voter ID / EPIC (PVC)', ...ID1, radius: 3.18, back: true },
      { id: 'rc', name: 'Vehicle RC (smart card)', ...ID1, radius: 3.18, back: true },
      { id: 'pmjay', name: 'Ayushman Bharat (PM-JAY) card', ...ID1, radius: 3.18, back: false },
      { id: 'abha', name: 'ABHA health card', ...ID1, radius: 3.18, back: true },
      { id: 'eshram', name: 'e-Shram card', ...ID1, radius: 3.18, back: true },
      { id: 'senior', name: 'Senior citizen / disability card (UDID)', ...ID1, radius: 3.18, back: true },
      { id: 'passport-page', name: 'Passport – data page (ID-3)', w: 125, h: 88, radius: 0, back: false },
      { id: 'passport-open', name: 'Passport – open spread (2 pages)', w: 125, h: 176, radius: 0, back: false },
      { id: 'dl-old', name: 'Old Driving Licence / ID-2 card', w: 105, h: 74, radius: 0, back: true },
    ],
  },
  {
    label: 'Photos',
    presets: [
      { id: 'photo-in', photo: true, name: 'Passport photo – India (35 × 45 mm)', w: 35, h: 45, radius: 0, back: false },
      { id: 'photo-2in', photo: true, name: 'Visa photo 2 × 2 in (51 × 51 mm)', w: 50.8, h: 50.8, radius: 0, back: false },
      { id: 'photo-stamp', photo: true, name: 'Stamp size photo (20 × 25 mm)', w: 20, h: 25, radius: 0, back: false },
    ],
  },
  {
    label: 'Other cards & standard sizes',
    presets: [
      { id: 'bank', name: 'Debit / Credit card', ...ID1, radius: 3.18, back: true },
      { id: 'idcard', name: 'Student / Employee ID card', ...ID1, radius: 3.18, back: true },
      { id: 'business', name: 'Business / Visiting card (3.5 × 2 in)', w: 88.9, h: 50.8, radius: 0, back: true },
      { id: 'id1', name: 'ISO ID-1 (85.6 × 54 mm)', ...ID1, radius: 3.18, back: true },
      { id: 'id2', name: 'ISO ID-2 (105 × 74 mm)', w: 105, h: 74, radius: 0, back: true },
      { id: 'id3', name: 'ISO ID-3 (125 × 88 mm)', w: 125, h: 88, radius: 0, back: false },
    ],
  },
];

export const CUSTOM_ID = 'custom';

export const PRESETS = Object.fromEntries(
  PRESET_GROUPS.flatMap((g) => g.presets).map((p) => [p.id, p])
);

export const PAPERS = {
  a4: { name: 'A4 (210 × 297 mm)', w: 210, h: 297 },
  letter: { name: 'US Letter (8.5 × 11 in)', w: 215.9, h: 279.4 },
  legal: { name: 'Legal (8.5 × 14 in)', w: 215.9, h: 355.6 },
  a5: { name: 'A5 (148 × 210 mm)', w: 148, h: 210 },
  a3: { name: 'A3 (297 × 420 mm)', w: 297, h: 420 },
  photo3r: { name: 'Photo paper 3R (3.5 × 5 in)', w: 88.9, h: 127 },
  photo4x6: { name: 'Photo paper 4R (4 × 6 in)', w: 101.6, h: 152.4 },
  photo5r: { name: 'Photo paper 5R (5 × 7 in)', w: 127, h: 177.8 },
  photo6r: { name: 'Photo paper 6R (6 × 8 in)', w: 152.4, h: 203.2 },
  photo8r: { name: 'Photo paper 8R (8 × 10 in)', w: 203.2, h: 254 },
  a6: { name: 'A6 (105 × 148 mm)', w: 105, h: 148 },
  custom: { name: 'Custom…', w: 210, h: 297 },
};

export const UNITS = {
  mm: { label: 'mm', factor: 1, step: 0.1, digits: 1 },
  cm: { label: 'cm', factor: 10, step: 0.01, digits: 2 },
  in: { label: 'in', factor: 25.4, step: 0.01, digits: 3 },
};
