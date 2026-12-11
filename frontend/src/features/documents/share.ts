// Saving and sharing generated files (voucher PDFs). The file is always fetched first, so the
// tap on Share or Download can act at once: iPhone Safari only opens the share sheet straight from
// a tap, not after waiting for a download.

/** True where the system share sheet can take this file (phones over HTTPS, some desktops). */
export function canShareFile(file: File): boolean {
  return (
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  )
}

/** True where the browser can show a PDF inside the page. Android Chrome cannot. */
export function canShowPdf(): boolean {
  return navigator.pdfViewerEnabled !== false
}

/** Save to the device: Downloads on a computer, the Files prompt on iPhone. */
export function saveFile(file: File): void {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.rel = 'noopener'
  document.body.append(link)
  link.click()
  link.remove()
  // Give slow phones time to start the download before the address stops working.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export type ShareResult = 'shared' | 'cancelled' | 'saved'

/** Opens the share sheet (WhatsApp, Mail, Files…). Where that is not possible, saves instead. */
export async function shareFile(file: File, title: string): Promise<ShareResult> {
  if (canShareFile(file)) {
    try {
      await navigator.share({ files: [file], title })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
      // Refused by the browser (for example the tap was too long ago): fall back to saving.
    }
  }
  saveFile(file)
  return 'saved'
}
