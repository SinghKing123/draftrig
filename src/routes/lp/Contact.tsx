import { useId, useRef, useState, type ReactNode } from 'react'
import { BRAND } from '@/brand'

/**
 * "Contact us": a button that opens the email address and phone number.
 *
 * A native <dialog>, so Escape closes it, focus stays inside while it is
 * open and goes back to the button after. On a computer it is a small card
 * in the middle of the window; on a phone it rises from the bottom, and the
 * address and the number are whole rows to tap, which open the mail app
 * and the dialler.
 *
 * Each button brings its own dialog. The page has three of them (the nav,
 * the Windows row and the footer), and three closed dialogs cost nothing.
 */

type Props = {
  className?: string
  /** For a button that shows only an icon. */
  label?: string
  children: ReactNode
}

export function ContactButton({ className, label, children }: Props) {
  const box = useRef<HTMLDialogElement>(null)
  const title = useId()

  return (
    <>
      <button type="button" className={className} aria-label={label} onClick={() => box.current?.showModal()}>
        {children}
      </button>
      <dialog
        ref={box}
        className="ct"
        aria-labelledby={title}
        /* A click on the dialog itself, outside the card, is a click on the backdrop. */
        onClick={(e) => e.target === e.currentTarget && box.current?.close()}
      >
        <div className="ct-card">
          <div className="ct-head">
            <h2 id={title}>Contact us</h2>
            <button type="button" className="ct-x" aria-label="Close" onClick={() => box.current?.close()}>
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                <path d="M2 2l10 10M12 2L2 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <p className="ct-lead">For a trial for your business, or any question about {BRAND.name}.</p>
          <ul className="ct-list">
            <Row kind="Email" href={`mailto:${BRAND.support}`} text={BRAND.support} />
            <Row kind="Phone" href={`tel:${BRAND.phone.tel}`} text={BRAND.phone.display} />
          </ul>
        </div>
      </dialog>
    </>
  )
}

function Row({ kind, href, text }: { kind: string; href: string; text: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      /* No clipboard (an old browser, or a page not served over https): the text is there to select. */
    }
  }

  return (
    <li>
      <a className="ct-row" href={href}>
        <span className="ct-k">{kind}</span>
        <span className="ct-v">{text}</span>
      </a>
      <button type="button" className="ct-copy" onClick={copy} aria-label={`Copy the ${kind.toLowerCase()}`}>
        {copied ? 'Copied' : 'Copy'}
      </button>
    </li>
  )
}
