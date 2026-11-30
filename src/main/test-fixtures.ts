// Synthetic documents for unit and E2E tests, built in memory: no real data, no binary files in the repo.
import { crc32, deflateRawSync } from 'node:zlib'

const pdfString = (s: string) => `(${s.replace(/[\\()]/g, '\\$&')})`

/**
 * Minimal valid PDF, one page per entry; each line of a page becomes a text line (Helvetica, WinAnsi: Latin-1 only).
 * An empty page has no text at all, like a scan.
 */
export function pdf(pages: string[]): Buffer {
  const contents = pages.map((page) =>
    page
      ? `BT /F1 11 Tf 14 TL 50 780 Td ${page
          .split('\n')
          .map((l) => `${pdfString(l)} Tj T*`)
          .join(' ')} ET`
      : '0.5 g 50 400 300 300 re f' // a grey box: something to look at, no text
  )
  return assemble(contents, ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'])
}

// Non-embedded CJK fonts that name a predefined CMap: pdf.js can only read them with the CMap files (cmaps/).
const CJK = {
  ja: { encoding: 'UniJIS-UCS2-H', font: 'KozMinPro-Regular', ordering: 'Japan1', supplement: 6 },
  zh: { encoding: 'UniGB-UCS2-H', font: 'STSong-Light', ordering: 'GB1', supplement: 5 },
  ko: { encoding: 'UniKS-UCS2-H', font: 'HYSMyeongJo-Medium', ordering: 'Korea1', supplement: 2 }
} as const

/** One page of CJK text (UCS-2 hex strings) in a non-embedded Type0 font: `ja`, `zh` or `ko`. */
export function cjkPdf(text: string, lang: keyof typeof CJK): Buffer {
  const { encoding, font, ordering, supplement } = CJK[lang]
  const hex = [...text].map((c) => c.codePointAt(0)!.toString(16).padStart(4, '0')).join('')
  const content = `BT /F1 11 Tf 14 TL 50 780 Td <${hex}> Tj ET`
  return assemble(
    [content],
    [
      // Object 3, the font the page uses; its descendant CIDFont sits inline, its descriptor (object 4) has no FontFile.
      `<< /Type /Font /Subtype /Type0 /BaseFont /${font} /Encoding /${encoding} /DescendantFonts [<< /Type /Font /Subtype /CIDFontType0 /BaseFont /${font} /CIDSystemInfo << /Registry (Adobe) /Ordering (${ordering}) /Supplement ${supplement} >> /FontDescriptor 4 0 R >>] >>`,
      `<< /Type /FontDescriptor /FontName /${font} /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>`
    ]
  )
}

/** Writes the objects: catalog, pages tree, the font objects (from object 3, the first is /F1), then one page per content stream. */
function assemble(contents: string[], fonts: string[]): Buffer {
  const objects: string[] = []
  const add = (body: string) => objects.push(body) // object number = index + 1
  add('<< /Type /Catalog /Pages 2 0 R >>')
  add('') // pages tree, filled in once the kids are known
  fonts.forEach(add)
  const kids: number[] = []
  for (const content of contents) {
    add(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`)
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length} 0 R >>`)
    kids.push(objects.length)
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`
  let out = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => {
    const at = Buffer.byteLength(out, 'latin1')
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const xref = Buffer.byteLength(out, 'latin1')
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}

/** ZIP archive, enough for DOCX: entries stored (method 0), or compressed like a real Word file with `deflate` (method 8). */
export function zip(files: Record<string, string>, deflate = false): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text)
    const data = deflate ? deflateRawSync(raw) : raw
    const fileName = Buffer.from(name)
    const crc = crc32(raw)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(deflate ? 8 : 0, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(fileName.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(deflate ? 8 : 0, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(raw.length, 24)
    central.writeUInt16LE(fileName.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, fileName, data)
    centrals.push(central, fileName)
    offset += local.length + fileName.length + data.length
  }
  const directory = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(centrals.length / 2, 8)
  end.writeUInt16LE(centrals.length / 2, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, directory, end])
}

const xmlText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Minimal DOCX with one paragraph per entry. */
export function docx(paragraphs: string[], deflate = false): Buffer {
  return zip(
    {
    '[Content_Types].xml':
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels':
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/document.xml':
      '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      paragraphs.map((p) => `<w:p><w:r><w:t xml:space="preserve">${xmlText(p)}</w:t></w:r></w:p>`).join('') +
      '</w:body></w:document>'
    },
    deflate
  )
}
