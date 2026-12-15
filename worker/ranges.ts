/**
 * Byte ranges for a static file.
 *
 * The assets binding hands back the whole file even when the request asks for
 * part of it. Browsers on the whole cope, but Safari (macOS and iOS) will not
 * play a video unless the server answers a Range request with 206 Partial
 * Content, so the video files are sent through the Worker and cut here.
 */
export async function withRanges(request: Request, whole: Response): Promise<Response> {
  if (!whole.ok) return whole
  const headers = new Headers(whole.headers)
  headers.set('accept-ranges', 'bytes')
  const head = request.method === 'HEAD'
  const range = request.headers.get('range')
  if (!range) return new Response(head ? null : whole.body, { status: 200, headers })

  const bytes = await whole.arrayBuffer()
  const size = bytes.byteLength
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
  let start = -1
  let end = -1
  if (m && (m[1] !== '' || m[2] !== '')) {
    if (m[1] === '') {
      // the last n bytes
      start = Math.max(0, size - Number(m[2]))
      end = size - 1
    } else {
      start = Number(m[1])
      end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
    }
  }
  if (start < 0 || start > end || start >= size) {
    return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}`, 'accept-ranges': 'bytes' } })
  }
  headers.set('content-range', `bytes ${start}-${end}/${size}`)
  headers.set('content-length', String(end - start + 1))
  return new Response(head ? null : bytes.slice(start, end + 1), { status: 206, headers })
}
