import { DatabaseBackup, FileDown, FileUp, type LucideIcon } from "lucide-react"

export const DATA_TABS = ["export", "import", "backup"] as const
export type DataTab = (typeof DATA_TABS)[number]
export const DEFAULT_DATA_TAB: DataTab = "export"

export interface DataTabInfo {
  id: DataTab
  label: string
  icon: LucideIcon
  summary: string
}

export const DATA_TAB_INFO: readonly DataTabInfo[] = [
  { id: "export", label: "Export", icon: FileDown, summary: "Download your whole collection, or only some books, as one .codex file." },
  { id: "import", label: "Import", icon: FileUp, summary: "Add books from a .codex archive or a CSV, after a dry-run preview." },
  { id: "backup", label: "Backup", icon: DatabaseBackup, summary: "A complete copy of the library, in one click or from the command line." },
]

export function parseDataTab(value: string | null | undefined): DataTab {
  return (DATA_TABS as readonly string[]).includes(value ?? "") ? (value as DataTab) : DEFAULT_DATA_TAB
}
