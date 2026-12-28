import { type BundledLocale, useI18n } from '@/i18n'
import { redesignCopy } from '@/i18n/redesign-copy'

/** Workspaces page copy (design/20261226-workspaces.md) — cross-agent collections of chats and rooms. */
export interface WorkspacesCopy {
  title: string
  subtitle: string
  createTitle: string
  nameLabel: string
  namePlaceholder: string
  goalLabel: string
  goalPlaceholder: string
  create: string
  cancel: string
  save: string
  back: string
  chats: string
  rooms: string
  addChat: string
  addRoom: string
  newChat: string
  newGroupChat: string
  add: string
  agentField: string
  chatField: string
  roomField: string
  remove: string
  deleteWorkspace: string
  emptyWorkspaces: string
  noMembers: string
  takeoverDeferred: string
  details: string
  deviceLabel: string
  createdLabel: string
  selectItem: string
  searchPlaceholder: string
  unavailableItem: string
}

const COPY: Record<BundledLocale, WorkspacesCopy> = {
  en: {
    title: 'Workspaces',
    subtitle: 'Chats and rooms gathered around one goal, across your agents.',
    createTitle: 'New workspace',
    nameLabel: 'Name',
    namePlaceholder: 'Launch prep',
    goalLabel: 'Goal',
    goalPlaceholder: 'What are these chats and rooms working toward?',
    create: 'Create workspace',
    cancel: 'Cancel',
    save: 'Save',
    back: 'All workspaces',
    chats: 'Chats',
    rooms: 'Rooms',
    addChat: 'Add existing chat',
    addRoom: 'Add existing room',
    newChat: 'New chat',
    newGroupChat: 'New group chat',
    add: 'Add',
    agentField: 'Agent',
    chatField: 'Chat',
    roomField: 'Room',
    remove: 'Remove',
    deleteWorkspace: 'Delete workspace',
    emptyWorkspaces: 'No workspaces yet. Create one to gather chats and rooms around a goal.',
    noMembers: 'Nothing here yet.',
    takeoverDeferred:
      'filed without takeover; its home gateway keeps authority and the goal applies only after a later takeover.',
    details: 'Details',
    deviceLabel: 'Device',
    createdLabel: 'Created',
    selectItem: 'Pick a chat or room on the left to open it here.',
    searchPlaceholder: 'Search workspaces',
    unavailableItem: 'This item is no longer available.'
  },
  fr: {
    title: 'Espaces de travail',
    subtitle: 'Discussions et salons réunis autour d’un objectif, entre vos agents.',
    createTitle: 'Nouvel espace de travail',
    nameLabel: 'Nom',
    namePlaceholder: 'Préparation du lancement',
    goalLabel: 'Objectif',
    goalPlaceholder: 'Que cherchent ces discussions et salons à accomplir ?',
    create: 'Créer l’espace de travail',
    cancel: 'Annuler',
    save: 'Enregistrer',
    back: 'Tous les espaces de travail',
    chats: 'Discussions',
    rooms: 'Salons',
    addChat: 'Ajouter une discussion existante',
    addRoom: 'Ajouter un salon existant',
    newChat: 'Nouvelle discussion',
    newGroupChat: 'Nouvelle discussion de groupe',
    add: 'Ajouter',
    agentField: 'Agent',
    chatField: 'Discussion',
    roomField: 'Salon',
    remove: 'Retirer',
    deleteWorkspace: 'Supprimer l’espace de travail',
    emptyWorkspaces:
      'Aucun espace de travail pour le moment. Créez-en un pour réunir discussions et salons autour d’un objectif.',
    noMembers: 'Rien ici pour le moment.',
    takeoverDeferred:
      "ajouté sans transfert ; sa gateway d'origine garde l'autorité et l'objectif ne s'appliquera qu'après un transfert ultérieur.",
    details: 'Détails',
    deviceLabel: 'Appareil',
    createdLabel: 'Créé le',
    selectItem: 'Choisissez une discussion ou un salon à gauche pour l’ouvrir ici.',
    searchPlaceholder: 'Rechercher des espaces de travail',
    unavailableItem: 'Cet élément n’est plus disponible.'
  },
  de: {
    title: 'Arbeitsbereiche',
    subtitle: 'Chats und Räume, versammelt um ein gemeinsames Ziel, über Ihre Agenten hinweg.',
    createTitle: 'Neuer Arbeitsbereich',
    nameLabel: 'Name',
    namePlaceholder: 'Launch-Vorbereitung',
    goalLabel: 'Ziel',
    goalPlaceholder: 'Worauf arbeiten diese Chats und Räume hin?',
    create: 'Arbeitsbereich erstellen',
    cancel: 'Abbrechen',
    save: 'Speichern',
    back: 'Alle Arbeitsbereiche',
    chats: 'Chats',
    rooms: 'Räume',
    addChat: 'Bestehenden Chat hinzufügen',
    addRoom: 'Bestehenden Raum hinzufügen',
    newChat: 'Neuer Chat',
    newGroupChat: 'Neuer Gruppenchat',
    add: 'Hinzufügen',
    agentField: 'Agent',
    chatField: 'Chat',
    roomField: 'Raum',
    remove: 'Entfernen',
    deleteWorkspace: 'Arbeitsbereich löschen',
    emptyWorkspaces: 'Noch keine Arbeitsbereiche. Erstellen Sie einen, um Chats und Räume um ein Ziel zu versammeln.',
    noMembers: 'Noch nichts hier.',
    takeoverDeferred:
      'ohne Übernahme abgelegt; seine Heimat-Gateway behält die Autorität, das Ziel gilt erst nach einer späteren Übernahme.',
    details: 'Details',
    deviceLabel: 'Gerät',
    createdLabel: 'Erstellt',
    selectItem: 'Wählen Sie links einen Chat oder Raum aus, um ihn hier zu öffnen.',
    searchPlaceholder: 'Arbeitsbereiche durchsuchen',
    unavailableItem: 'Dieses Element ist nicht mehr verfügbar.'
  },
  es: {
    title: 'Espacios de trabajo',
    subtitle: 'Chats y salas reunidos en torno a un objetivo, entre tus agentes.',
    createTitle: 'Nuevo espacio de trabajo',
    nameLabel: 'Nombre',
    namePlaceholder: 'Preparación del lanzamiento',
    goalLabel: 'Objetivo',
    goalPlaceholder: '¿Hacia qué trabajan estos chats y salas?',
    create: 'Crear espacio de trabajo',
    cancel: 'Cancelar',
    save: 'Guardar',
    back: 'Todos los espacios de trabajo',
    chats: 'Chats',
    rooms: 'Salas',
    addChat: 'Añadir un chat existente',
    addRoom: 'Añadir una sala existente',
    newChat: 'Nuevo chat',
    newGroupChat: 'Nuevo chat grupal',
    add: 'Añadir',
    agentField: 'Agente',
    chatField: 'Chat',
    roomField: 'Sala',
    remove: 'Quitar',
    deleteWorkspace: 'Eliminar espacio de trabajo',
    emptyWorkspaces: 'Aún no hay espacios de trabajo. Crea uno para reunir chats y salas en torno a un objetivo.',
    noMembers: 'Nada por aquí todavía.',
    takeoverDeferred:
      'archivado sin transferencia; su gateway de origen conserva la autoridad y el objetivo se aplicará solo tras una transferencia posterior.',
    details: 'Detalles',
    deviceLabel: 'Dispositivo',
    createdLabel: 'Creado',
    selectItem: 'Elige un chat o una sala a la izquierda para abrirlo aquí.',
    searchPlaceholder: 'Buscar espacios de trabajo',
    unavailableItem: 'Este elemento ya no está disponible.'
  },
  ja: {
    title: 'ワークスペース',
    subtitle: '複数のエージェントにわたり、1つの目標の下に集められたチャットとルーム。',
    createTitle: '新しいワークスペース',
    nameLabel: '名前',
    namePlaceholder: 'ローンチ準備',
    goalLabel: '目標',
    goalPlaceholder: 'これらのチャットとルームは何を目指していますか？',
    create: 'ワークスペースを作成',
    cancel: 'キャンセル',
    save: '保存',
    back: 'すべてのワークスペース',
    chats: 'チャット',
    rooms: 'ルーム',
    addChat: '既存のチャットを追加',
    addRoom: '既存のルームを追加',
    newChat: '新しいチャット',
    newGroupChat: '新しいグループチャット',
    add: '追加',
    agentField: 'エージェント',
    chatField: 'チャット',
    roomField: 'ルーム',
    remove: '削除',
    deleteWorkspace: 'ワークスペースを削除',
    emptyWorkspaces: 'ワークスペースはまだありません。目標の下にチャットとルームを集めるために1つ作成しましょう。',
    noMembers: 'まだ何もありません。',
    takeoverDeferred:
      '引き継ぎなしで追加されました。本拠地ゲートウェイが権限を保持し、目標は後の引き継ぎ後に適用されます。',
    details: '詳細',
    deviceLabel: 'デバイス',
    createdLabel: '作成日',
    selectItem: '左側のチャットまたはルームを選ぶと、ここで開きます。',
    searchPlaceholder: 'ワークスペースを検索',
    unavailableItem: 'この項目は利用できなくなりました。'
  },
  zh: {
    title: '工作区',
    subtitle: '跨智能体围绕同一目标汇聚的对话与群聊。',
    createTitle: '新建工作区',
    nameLabel: '名称',
    namePlaceholder: '上线准备',
    goalLabel: '目标',
    goalPlaceholder: '这些对话和群聊在为什么努力？',
    create: '创建工作区',
    cancel: '取消',
    save: '保存',
    back: '所有工作区',
    chats: '对话',
    rooms: '群聊',
    addChat: '添加现有对话',
    addRoom: '添加现有群聊',
    newChat: '新建对话',
    newGroupChat: '新建群聊',
    add: '添加',
    agentField: '智能体',
    chatField: '对话',
    roomField: '群聊',
    remove: '移除',
    deleteWorkspace: '删除工作区',
    emptyWorkspaces: '还没有工作区。创建一个即可围绕目标汇聚对话与群聊。',
    noMembers: '这里还什么都没有。',
    takeoverDeferred: '未接管即归档；其主网关仍保留权威，目标将在后续接管后生效。',
    details: '详情',
    deviceLabel: '设备',
    createdLabel: '创建于',
    selectItem: '从左侧选择一个对话或群聊，在此打开。',
    searchPlaceholder: '搜索工作区',
    unavailableItem: '此项目已不可用。'
  },
  'zh-hant': {
    title: '工作區',
    subtitle: '跨智能體圍繞同一目標匯聚的對話與群聊。',
    createTitle: '新增工作區',
    nameLabel: '名稱',
    namePlaceholder: '上線準備',
    goalLabel: '目標',
    goalPlaceholder: '這些對話和群聊在為什麼努力？',
    create: '建立工作區',
    cancel: '取消',
    save: '儲存',
    back: '所有工作區',
    chats: '對話',
    rooms: '群聊',
    addChat: '新增現有對話',
    addRoom: '新增現有群聊',
    newChat: '新增對話',
    newGroupChat: '新增群聊',
    add: '新增',
    agentField: '智慧體',
    chatField: '對話',
    roomField: '群聊',
    remove: '移除',
    deleteWorkspace: '刪除工作區',
    emptyWorkspaces: '還沒有工作區。建立一個即可圍繞目標匯聚對話與群聊。',
    noMembers: '這裡還什麼都沒有。',
    takeoverDeferred: '未接管即歸檔；其主網關仍保留權威，目標將在後續接管後生效。',
    details: '詳細',
    deviceLabel: '裝置',
    createdLabel: '建立於',
    selectItem: '從左側選擇一個對話或群聊，在此開啟。',
    searchPlaceholder: '搜尋工作區',
    unavailableItem: '此項目已無法使用。'
  },
  ru: {
    title: 'Рабочие пространства',
    subtitle: 'Чаты и комнаты, собранные вокруг одной цели, у ваших агентов.',
    createTitle: 'Новое рабочее пространство',
    nameLabel: 'Название',
    namePlaceholder: 'Подготовка запуска',
    goalLabel: 'Цель',
    goalPlaceholder: 'К чему стремятся эти чаты и комнаты?',
    create: 'Создать рабочее пространство',
    cancel: 'Отмена',
    save: 'Сохранить',
    back: 'Все рабочие пространства',
    chats: 'Чаты',
    rooms: 'Комнаты',
    addChat: 'Добавить существующий чат',
    addRoom: 'Добавить существующую комнату',
    newChat: 'Новый чат',
    newGroupChat: 'Новый групповой чат',
    add: 'Добавить',
    agentField: 'Агент',
    chatField: 'Чат',
    roomField: 'Комната',
    remove: 'Убрать',
    deleteWorkspace: 'Удалить рабочее пространство',
    emptyWorkspaces: 'Рабочих пространств пока нет. Создайте одно, чтобы собрать чаты и комнаты вокруг цели.',
    noMembers: 'Здесь пока ничего нет.',
    takeoverDeferred:
      'добавлено без передачи; домашний шлюз сохраняет полномочия, и цель применится только после последующей передачи.',
    details: 'Детали',
    deviceLabel: 'Устройство',
    createdLabel: 'Создано',
    selectItem: 'Выберите чат или комнату слева, чтобы открыть их здесь.',
    searchPlaceholder: 'Поиск рабочих пространств',
    unavailableItem: 'Этот элемент больше недоступен.'
  },
  ar: {
    title: 'مساحات العمل',
    subtitle: 'محادثات وغرف مجمعة حول هدف واحد، عبر وكلائك.',
    createTitle: 'مساحة عمل جديدة',
    nameLabel: 'الاسم',
    namePlaceholder: 'التحضير للإطلاق',
    goalLabel: 'الهدف',
    goalPlaceholder: 'ما الذي تعمل هذه المحادثات والغرف من أجله؟',
    create: 'إنشاء مساحة العمل',
    cancel: 'إلغاء',
    save: 'حفظ',
    back: 'كل مساحات العمل',
    chats: 'المحادثات',
    rooms: 'الغرف',
    addChat: 'إضافة محادثة موجودة',
    addRoom: 'إضافة غرفة موجودة',
    newChat: 'محادثة جديدة',
    newGroupChat: 'محادثة جماعية جديدة',
    add: 'إضافة',
    agentField: 'الوكيل',
    chatField: 'محادثة',
    roomField: 'غرفة',
    remove: 'إزالة',
    deleteWorkspace: 'حذف مساحة العمل',
    emptyWorkspaces: 'لا توجد مساحات عمل بعد. أنشئ واحدة لتجميع المحادثات والغرف حول هدف.',
    noMembers: 'لا شيء هنا بعد.',
    takeoverDeferred: 'تمت الإضافة دون استلام؛ تحتفظ بوابته الأصلية بالصلاحية ولا ينطبق الهدف إلا بعد استلام لاحق.',
    details: 'التفاصيل',
    deviceLabel: 'الجهاز',
    createdLabel: 'أُنشئ',
    selectItem: 'اختر محادثة أو غرفة من اليسار لفتحها هنا.',
    searchPlaceholder: 'البحث في مساحات العمل',
    unavailableItem: 'هذا العنصر لم يعد متاحًا.'
  }
}

export const workspacesCopy = redesignCopy('workspaces', COPY)

export function useWorkspacesCopy(): WorkspacesCopy {
  return workspacesCopy(useI18n().locale)
}
