'use client'
import { useEffect } from 'react'

/** Браузердің стандартты (ағылшын) тексеру хабарламаларын қазақшаға ауыстырады */
export default function KazakhValidation() {
  useEffect(() => {
    const onInvalid = (e: Event) => {
      const t = e.target as HTMLInputElement
      if (!t.validity) return
      if (t.validity.valueMissing) t.setCustomValidity('Бұл өрісті толтырыңыз')
      else if (t.validity.typeMismatch || t.validity.badInput || t.validity.patternMismatch) t.setCustomValidity('Мәнді дұрыс енгізіңіз')
      else if (t.validity.rangeUnderflow || t.validity.rangeOverflow || t.validity.stepMismatch) t.setCustomValidity('Мән рұқсат етілген аралықта емес')
      else if (t.validity.tooShort) t.setCustomValidity('Мән тым қысқа')
    }
    const onInput = (e: Event) => (e.target as HTMLInputElement).setCustomValidity?.('')
    document.addEventListener('invalid', onInvalid, true)
    document.addEventListener('input', onInput, true)
    return () => { document.removeEventListener('invalid', onInvalid, true); document.removeEventListener('input', onInput, true) }
  }, [])
  return null
}
