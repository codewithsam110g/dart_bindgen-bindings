// The calls main.dart makes, made directly on the library (the global pdfjsLib) in plain JavaScript.
[
  pdfjsLib.version,
  pdfjsLib.getPdfFilenameFromUrl('https://example.com/docs/report.pdf?download=1', 'default.pdf'),
  pdfjsLib.getPdfFilenameFromUrl('https://example.com/docs/nope?download=1', 'default.pdf'),
  pdfjsLib.isDataScheme('data:application/pdf;base64,JVBERi0='),
  pdfjsLib.isDataScheme('https://example.com/a.pdf'),
  pdfjsLib.isPdfFile('something.PDF'),
  pdfjsLib.isPdfFile('something.txt'),
].forEach(emit);
