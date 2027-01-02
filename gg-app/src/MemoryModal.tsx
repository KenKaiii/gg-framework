import { useCallback, useEffect, useState } from "react";
import { Icon } from "./Icon";
import {
  deleteJiwa,
  deleteMemory,
  isJiwaChangeEvent,
  isMemoryChangeEvent,
  listJiwa,
  listMemories,
  subscribe,
  type JiwaEntry,
  type JiwaSnapshot,
  type Memory,
  type MemorySnapshot,
} from "./agent";
import { Modal } from "./Modal";
import { Pill } from "./settings-ui";
import { SettingsTabBar } from "./SettingsTabBar";
import { RowsSkeleton } from "./Skeleton";
import "./SidePanel.css";

interface Props {
  onClose: () => void;
}

type BrainTab = "memories" | "jiwa";
type BrainEntry = Memory | JiwaEntry;

const EMPTY_MEMORY_SNAPSHOT: MemorySnapshot = { memories: [], softLimit: 60, hardLimit: 90 };
const EMPTY_JIWA_SNAPSHOT: JiwaSnapshot = { jiwa: [], softLimit: 60, hardLimit: 90 };

function updatedLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

function entryDetail(entry: BrainEntry): string {
  const category = entry.category.charAt(0).toUpperCase() + entry.category.slice(1);
  return `${category} · Importance ${entry.importance} of 5 · Updated ${updatedLabel(entry.updatedAt)}`;
}

export function MemoryModal({ onClose }: Props): React.ReactElement {
  const [activeTab, setActiveTab] = useState<BrainTab>("memories");
  const [memories, setMemories] = useState<MemorySnapshot>(EMPTY_MEMORY_SNAPSHOT);
  const [jiwa, setJiwa] = useState<JiwaSnapshot>(EMPTY_JIWA_SNAPSHOT);
  const [loading, setLoading] = useState<Record<BrainTab, boolean>>({
    memories: true,
    jiwa: true,
  });
  const [errors, setErrors] = useState<Record<BrainTab, string | null>>({
    memories: null,
    jiwa: null,
  });
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  const refreshMemories = useCallback(async (): Promise<void> => {
    try {
      setMemories(await listMemories());
      setErrors((current) => ({ ...current, memories: null }));
    } catch (cause) {
      setErrors((current) => ({
        ...current,
        memories: cause instanceof Error ? cause.message : String(cause),
      }));
    } finally {
      setLoading((current) => ({ ...current, memories: false }));
    }
  }, []);

  const refreshJiwa = useCallback(async (): Promise<void> => {
    try {
      setJiwa(await listJiwa());
      setErrors((current) => ({ ...current, jiwa: null }));
    } catch (cause) {
      setErrors((current) => ({
        ...current,
        jiwa: cause instanceof Error ? cause.message : String(cause),
      }));
    } finally {
      setLoading((current) => ({ ...current, jiwa: false }));
    }
  }, []);

  useEffect(() => {
    void refreshMemories();
    void refreshJiwa();
    return subscribe((event) => {
      if (isMemoryChangeEvent(event)) void refreshMemories();
      if (isJiwaChangeEvent(event)) void refreshJiwa();
    });
  }, [refreshJiwa, refreshMemories]);

  const remove = useCallback(async (tab: BrainTab, entry: BrainEntry): Promise<void> => {
    const key = `${tab}:${entry.id}`;
    setDeletingKey(key);
    try {
      if (tab === "memories") setMemories(await deleteMemory(entry.id));
      else setJiwa(await deleteJiwa(entry.id));
      setErrors((current) => ({ ...current, [tab]: null }));
    } catch (cause) {
      setErrors((current) => ({
        ...current,
        [tab]: cause instanceof Error ? cause.message : String(cause),
      }));
    } finally {
      setDeletingKey((current) => (current === key ? null : current));
    }
  }, []);

  const entries: BrainEntry[] = activeTab === "memories" ? memories.memories : jiwa.jiwa;
  const label = activeTab === "memories" ? "memories" : "Jiwa";
  const error = errors[activeTab];
  const isLoading = loading[activeTab];

  return (
    <Modal title="Brain" onClose={onClose} className="memory-modal">
      <SettingsTabBar
        tabs={[
          {
            id: "memories",
            label: "Memories",
            icon: "list",
            count: loading.memories || errors.memories ? undefined : memories.memories.length,
          },
          {
            id: "jiwa",
            label: "Jiwa",
            icon: "prompt",
            count: loading.jiwa || errors.jiwa ? undefined : jiwa.jiwa.length,
          },
        ]}
        selected={activeTab}
        onSelect={setActiveTab}
        panelId="brain-panel"
        label="Brain contents"
        tabIdPrefix="brain-tab"
      />
      <div
        id="brain-panel"
        className="brain-scroll"
        role="tabpanel"
        aria-labelledby={`brain-tab-${activeTab}`}
        tabIndex={0}
        key={activeTab}
      >
        {isLoading ? (
          <RowsSkeleton rows={4} label={`Reading ${label}…`} />
        ) : error ? (
          <div className="sp-empty" role="alert">
            <p>
              Couldn't load {label}: {error}
            </p>
            <Pill
              onClick={() => void (activeTab === "memories" ? refreshMemories() : refreshJiwa())}
            >
              Try again
            </Pill>
          </div>
        ) : entries.length === 0 ? (
          <p className="sp-empty">
            {activeTab === "memories" ? "No durable memories yet." : "No Jiwa instructions yet."}
          </p>
        ) : (
          <ul className="sp-list tool-list brain-list" aria-label={label}>
            {entries.map((entry) => (
              <li key={entry.id}>
                <div className="sp-row">
                  <span className="sp-row-text">
                    <span className="sp-row-name">{entry.text}</span>
                    {/* ui-design: keep middot-join — the app's readout style (Checklist, Git panel). */}
                    <span className="sp-row-detail">{entryDetail(entry)}</span>
                  </span>
                  <span className="sp-row-acts">
                    <button
                      type="button"
                      className="key sp-icon"
                      aria-label={`Delete ${activeTab === "memories" ? "memory" : "Jiwa instruction"}: ${entry.text}`}
                      title={activeTab === "memories" ? "Delete memory" : "Delete Jiwa instruction"}
                      disabled={deletingKey === `${activeTab}:${entry.id}`}
                      onClick={() => void remove(activeTab, entry)}
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
