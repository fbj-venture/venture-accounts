import { readPdfStreamWithProgress, type ImportEvent } from "@app/bank-statement-importer"
import { createFileRoute } from "@tanstack/react-router"
import { getVerifiedSession } from "#/lib/auth-session.server.ts"
import {
  MAX_PDF_IMPORT_BYTES,
  PDF_IMPORT_REQUEST_OVERHEAD_BYTES,
  pdfTooLargeMessage,
} from "#/lib/pdf-import.ts"

// One event per phase, streamed to the client as Server-Sent Events so the
// upload UI can show progress as it happens (upload received, extracting,
// extracted, then one event per row as it's imported) rather than waiting
// for the whole pipeline to finish before showing anything.
export type UploadEvent =
  | { phase: "uploaded"; fileName: string; size: number }
  | ImportEvent
  | { phase: "error"; message: string }

export const Route = createFileRoute("/api/books/import")({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const session = await getVerifiedSession(request.headers)
        if (!session) {
          return new Response("Unauthorized", { status: 401 })
        }

        // Refuse an oversize upload before reading it: formData() buffers the
        // whole body in memory.
        const declaredLength = Number(request.headers.get("content-length"))
        if (declaredLength > MAX_PDF_IMPORT_BYTES + PDF_IMPORT_REQUEST_OVERHEAD_BYTES) {
          return new Response(pdfTooLargeMessage, { status: 413 })
        }

        const formData = await request.formData()
        const file = formData.get("file")
        const rawDescription = formData.get("description")
        const description = typeof rawDescription === "string" ? rawDescription.trim() : ""
        // Which PDF layout this is: Standard Bank's official monthly statement
        // (default), its Transaction History Statement downloaded from the
        // bank's website, or an FNB statement.
        const requestedLayout = formData.get("layout")
        const layout =
          requestedLayout === "history" || requestedLayout === "fnb" ? requestedLayout : "statement"

        if (!(file instanceof File)) {
          return new Response("No file was uploaded.", { status: 400 })
        }

        if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
          return new Response("Only PDF documents are supported.", {
            status: 400,
          })
        }

        // Also checked after parsing: Content-Length is absent on a chunked upload.
        if (file.size > MAX_PDF_IMPORT_BYTES) {
          return new Response(pdfTooLargeMessage, { status: 413 })
        }

        const encoder = new TextEncoder()

        const stream = new ReadableStream({
          async start(controller) {
            function send(event: UploadEvent) {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
            }

            send({ phase: "uploaded", fileName: file.name, size: file.size })

            try {
              const bytes = new Uint8Array(await file.arrayBuffer())
              await readPdfStreamWithProgress(bytes, session.user.id, send, {
                description: description || undefined,
                layout,
              })
            } catch (error) {
              send({
                phase: "error",
                message: error instanceof Error ? error.message : "Failed to import the statement.",
              })
            } finally {
              controller.close()
            }
          },
        })

        return new Response(stream, {
          headers: {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
          },
        })
      },
    },
  },
})
