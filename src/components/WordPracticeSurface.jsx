import './WordPracticeSurface.css'

function preventTextAction(event) {
  // Keep native selection and editing available in dictation answer fields.
  if (event.target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')) return
  event.preventDefault()
}

export default function WordPracticeSurface({ as: Element = 'div', className = '', children }) {
  return (
    <Element
      className={`${className} word-practice-protected notranslate`}
      translate="no"
      onContextMenu={preventTextAction}
      onDragStart={preventTextAction}
    >
      {children}
    </Element>
  )
}
