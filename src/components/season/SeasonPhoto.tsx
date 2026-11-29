/**
 * The season pages' photograph (Run 6 recovery): the Rio corner sofa on the
 * shop's own set, from the Codex set extensions of the owner's photo (the sofa,
 * its labels and contact shadows are the original pixels; the room around it and
 * the tree were extended). Responsive copies were checked against the master
 * inside the sofa mask (near-lossless WebP, maximum difference 2 of 255).
 * Christmas-dressed until 24 December UK time, then the plain room. Each screen
 * size downloads only its own file.
 */
const R6 = '/hero/r6'
const set = (name: string, widths: number[]) => widths.map((w) => `${R6}/${name}-${w}.webp ${w}w`).join(', ')
const CLD = 'https://res.cloudinary.com/iv3tp2iq/image/upload'
const RIO = 'v1792009447/Rio-Chesterfield-5-Seater-Corner-High-Back-Sofa.png'

export function SeasonPhoto({ christmas, priority = true }: { christmas: boolean; priority?: boolean }) {
  const phone = christmas
    ? { src: `${R6}/rio-xmas-mobile-640.webp`, srcSet: set('rio-xmas-mobile', [480, 640, 828]), w: 1600, h: 1054 }
    : { src: `${CLD}/f_auto,q_auto,w_640/${RIO}`, srcSet: [480, 640, 828].map((w) => `${CLD}/f_auto,q_auto,w_${w}/${RIO} ${w}w`).join(', '), w: 1254, h: 1254 }
  const tablet = christmas ? { srcSet: set('rio-xmas-wide-tab', [768, 1024, 1280]), w: 1680, h: 1050 } : { srcSet: set('rio-tablet', [768, 1024, 1280]), w: 1600, h: 1000 }
  const wide = christmas ? { srcSet: set('rio-xmas-wide', [1280, 1600]), w: 2400, h: 1050 } : { srcSet: set('rio-wide', [1280, 1600]), w: 2400, h: 1050 }
  const alt = christmas
    ? 'The Rio chesterfield corner sofa in silver grey velvet in front of a burgundy velvet arch, with a Christmas tree and presents beside it'
    : 'The Rio chesterfield corner sofa in silver grey velvet in front of a burgundy velvet arch in a panelled room with an oak floor'
  return (
    <picture>
      <source media="(min-width: 1024px)" srcSet={wide.srcSet} sizes="(min-width: 1200px) 1152px, 96vw" width={wide.w} height={wide.h} />
      <source media="(min-width: 640px)" srcSet={tablet.srcSet} sizes="96vw" width={tablet.w} height={tablet.h} />
      <img
        src={phone.src}
        srcSet={phone.srcSet}
        sizes="92vw"
        width={phone.w}
        height={phone.h}
        alt={alt}
        fetchPriority={priority ? 'high' : 'auto'}
        loading={priority ? 'eager' : 'lazy'}
        className="block h-auto w-full"
      />
    </picture>
  )
}
