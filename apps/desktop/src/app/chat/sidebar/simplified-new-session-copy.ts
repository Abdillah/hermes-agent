import { useI18n } from '@/i18n'
import { redesignCopy } from '@/i18n/redesign-copy'
import type { BundledLocale } from '@/i18n/types'

const copy = {
  en: {
    chatScope: 'Chats from',
    allAgents: 'All agents',
    blank: 'Start blank chat',
    blankHint: 'Uses the default agent on this machine.'
  },
  fr: {
    chatScope: 'Discussions de',
    allAgents: 'Tous les agents',
    blank: 'Démarrer une discussion vierge',
    blankHint: 'Utilise l’agent par défaut de cette machine.'
  },
  de: {
    chatScope: 'Chats von',
    allAgents: 'Alle Agenten',
    blank: 'Leeren Chat starten',
    blankHint: 'Verwendet den Standardagenten dieses Rechners.'
  },
  es: {
    chatScope: 'Chats de',
    allAgents: 'Todos los agentes',
    blank: 'Iniciar chat en blanco',
    blankHint: 'Usa el agente predeterminado de esta máquina.'
  },
  ja: {
    chatScope: 'チャットの表示元',
    allAgents: 'すべてのエージェント',
    blank: '空のチャットを開始',
    blankHint: 'このマシンのデフォルトエージェントを使用します。'
  },
  zh: {
    chatScope: '对话来源',
    allAgents: '所有智能体',
    blank: '开始空白对话',
    blankHint: '使用此机器的默认智能体。'
  },
  'zh-hant': {
    chatScope: '對話來源',
    allAgents: '所有智慧體',
    blank: '開始空白對話',
    blankHint: '使用此機器的預設智慧體。'
  },
  ru: {
    chatScope: 'Чаты от',
    allAgents: 'Все агенты',
    blank: 'Начать пустой чат',
    blankHint: 'Используется агент по умолчанию на этом компьютере.'
  },
  ar: {
    chatScope: 'المحادثات من',
    allAgents: 'كل الوكلاء',
    blank: 'بدء محادثة فارغة',
    blankHint: 'يستخدم الوكيل الافتراضي على هذا الجهاز.'
  }
} satisfies Record<BundledLocale, { chatScope: string; allAgents: string; blank: string; blankHint: string }>

export const newSessionCopy = redesignCopy('newSession', copy)

export function useNewSessionCopy() {
  const { locale } = useI18n()

  return newSessionCopy(locale)
}
