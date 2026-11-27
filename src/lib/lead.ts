import { config, consentText } from '../config'

export type LeadInput = {
  nome: string
  empresa: string
  cnpj: string
  email: string
  whatsapp: string
  consentimento: boolean
}

export type LeadErrors = Partial<Record<keyof LeadInput, string>>

const STORAGE_KEY = 'valore-lead'
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export const onlyDigits = (v: string) => v.replace(/\D/g, '')

/** CNPJ sem pontuação, em maiúsculas (aceita o CNPJ alfanumérico de 2026). */
export const cleanCnpj = (v: string) => v.toUpperCase().replace(/[^0-9A-Z]/g, '')

/** Máscara 00.000.000/0000-00 (as 12 primeiras posições podem ter letras). */
export function maskCnpj(value: string) {
  const c = cleanCnpj(value).slice(0, 14)
  const parts = [c.slice(0, 2), c.slice(2, 5), c.slice(5, 8), c.slice(8, 12), c.slice(12, 14)]
  let out = parts[0]
  if (parts[1]) out += '.' + parts[1]
  if (parts[2]) out += '.' + parts[2]
  if (parts[3]) out += '/' + parts[3]
  if (parts[4]) out += '-' + parts[4]
  return out
}

/** Confere os dígitos verificadores do CNPJ numérico ou alfanumérico (módulo 11). */
export function isValidCnpj(value: string) {
  const c = cleanCnpj(value)
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(c) || /^(.)\1{13}$/.test(c)) return false
  const val = (ch: string) => ch.charCodeAt(0) - 48
  const dv = (base: string) => {
    const weights = base.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    const sum = [...base].reduce((acc, ch, i) => acc + val(ch) * weights[i], 0)
    const r = sum % 11
    return r < 2 ? 0 : 11 - r
  }
  const d1 = dv(c.slice(0, 12))
  const d2 = dv(c.slice(0, 12) + d1)
  return c.endsWith(`${d1}${d2}`)
}

/** Máscara (44) 99999-9999 / (44) 3122-0433 */
export function maskPhone(value: string) {
  const d = onlyDigits(value).slice(0, 11)
  if (d.length <= 2) return d.length ? `(${d}` : ''
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}

export function validateLead(v: LeadInput): LeadErrors {
  const e: LeadErrors = {}
  if (v.nome.trim().length < 3) e.nome = 'Informe o seu nome.'
  if (v.empresa.trim().length < 2) e.empresa = 'Informe o nome da empresa.'
  if (!isValidCnpj(v.cnpj)) e.cnpj = 'Informe um CNPJ válido.'
  if (!EMAIL_RE.test(v.email.trim())) e.email = 'Informe um e-mail válido.'
  const phone = onlyDigits(v.whatsapp)
  if (phone.length < 10 || phone.length > 11) e.whatsapp = 'Informe o WhatsApp com DDD.'
  if (!v.consentimento) e.consentimento = 'Para receber o material, é preciso autorizar o uso dos dados.'
  return e
}

function trackingParams() {
  const params = new URLSearchParams(window.location.search)
  const keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid']
  return Object.fromEntries(keys.map((k) => [k, params.get(k) ?? '']))
}

/**
 * Envia o lead ao Google Apps Script (planilha + e-mail com o guia).
 * O envio usa `text/plain` para evitar o preflight de CORS do Apps Script.
 */
export async function submitLead(v: LeadInput) {
  const payload = {
    nome: v.nome.trim(),
    empresa: v.empresa.trim(),
    cnpj: maskCnpj(v.cnpj),
    // compatibilidade: o script antigo da planilha lê este campo
    regime: maskCnpj(v.cnpj),
    email: v.email.trim().toLowerCase(),
    whatsapp: `+55${onlyDigits(v.whatsapp)}`,
    consentimento: v.consentimento ? 'Sim' : 'Não',
    consentimento_texto: consentText,
    data: new Date().toISOString(),
    pagina: window.location.href,
    referencia: document.referrer,
    ...trackingParams(),
  }

  if (config.leadEndpoint) {
    await fetch(config.leadEndpoint, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    })
  } else if (import.meta.env.DEV) {
    console.warn('[Valore] VITE_LEAD_ENDPOINT não configurado. Lead não enviado:', payload)
  }

  // Evento para o Google Tag Manager (conversão de lead), sem dados pessoais.
  const w = window as unknown as { dataLayer?: Record<string, unknown>[] }
  w.dataLayer = w.dataLayer || []
  w.dataLayer.push({ event: 'generate_lead', form_name: 'guia_reforma_tributaria' })

  try {
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ nome: payload.nome, empresa: payload.empresa, cnpj: payload.cnpj }),
    )
  } catch {
    /* navegação privada: segue sem personalização */
  }
}

export function readStoredLead(): { nome: string; empresa: string; cnpj?: string } | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}
