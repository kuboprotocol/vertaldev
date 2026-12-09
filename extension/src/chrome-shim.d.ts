// Tipos mínimos das APIs de extensão (sem depender de @types/chrome, que não está no projeto).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
declare const chrome: any;
declare namespace chrome {
  namespace tabs {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    type Tab = { id?: number; url?: string; title?: string; status?: string; windowId: number; groupId?: number; [k: string]: any };
  }
  namespace runtime {
    type MessageSender = { id?: string; url?: string; tab?: tabs.Tab };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    type Reply = (response?: any) => void;
  }
  namespace storage {
    type Changes = Record<string, { oldValue?: unknown; newValue?: unknown }>;
  }
  namespace tabGroups {
    type TabGroup = { id: number; title?: string };
  }
}
