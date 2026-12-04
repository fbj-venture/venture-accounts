// Rules for importing a bank statement PDF (routes/api/books/import). No
// server-only imports, so the form and the server check against the same values.

// A real monthly statement is well under 1 MB; this leaves plenty of room for a
// long Transaction History PDF while stopping a huge upload from being read
// into memory and parsed.
export const MAX_PDF_IMPORT_BYTES = 10 * 1024 * 1024

// The multipart envelope (field names, the description, boundaries) on top of
// the file itself, for checking the request's Content-Length before the body is read.
export const PDF_IMPORT_REQUEST_OVERHEAD_BYTES = 64 * 1024

export const pdfTooLargeMessage = `The PDF can be at most ${MAX_PDF_IMPORT_BYTES / 1024 / 1024} MB.`
