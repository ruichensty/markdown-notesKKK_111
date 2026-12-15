import { memo, useLayoutEffect, useRef } from "react";
import type { Note } from "@types";

interface NoteTabsProps {
  tabs: Note[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onNew: () => void;
  favorite: boolean;
  pinned: boolean;
  sync: boolean;
  split: boolean;
  onFavorite: () => void;
  onPin: () => void;
  onSync: () => void;
}

function TabAction({
  label,
  pressed,
  path,
  onClick,
}: {
  label: string;
  pressed?: boolean;
  path: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="note-tab-action"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
    >
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={path} />
      </svg>
    </button>
  );
}

export const NoteTabs = memo(function NoteTabs({
  tabs,
  activeId,
  onSelect,
  onClose,
  onNew,
  favorite,
  pinned,
  sync,
  split,
  onFavorite,
  onPin,
  onSync,
}: NoteTabsProps) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    list.current
      ?.querySelector('[aria-selected="true"]')
      ?.parentElement?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [activeId, tabs.length]);
  return (
    <div className="note-tab-bar">
      <div
        className="note-tab-list scrollbar-thin"
        role="tablist"
        aria-label="已打开的笔记"
        ref={list}
      >
        {tabs.map((note, index) => {
          const name = note.title.trim() || "未命名笔记";
          const active = note.id === activeId;
          return (
            <div key={note.id} className="note-tab" data-active={active} role="presentation">
              <button
                type="button"
                role="tab"
                title={name}
                aria-selected={active}
                aria-controls="notes-workspace"
                tabIndex={active || (!activeId && index === 0) ? 0 : -1}
                onClick={() => onSelect(note.id)}
                onKeyDown={event => {
                  if (event.altKey || event.ctrlKey || event.metaKey) return;
                  let next = index;
                  switch (event.key) {
                    case "ArrowRight":
                      next = (index + 1) % tabs.length;
                      break;
                    case "ArrowLeft":
                      next = (index + tabs.length - 1) % tabs.length;
                      break;
                    case "Home":
                      next = 0;
                      break;
                    case "End":
                      next = tabs.length - 1;
                      break;
                    case "Delete": {
                      event.preventDefault();
                      const neighbor = index + 1 < tabs.length ? index + 1 : index - 1;
                      const buttons =
                        list.current?.querySelectorAll<HTMLButtonElement>("[role=tab]");
                      buttons?.[neighbor]?.focus();
                      onClose(note.id);
                      return;
                    }
                    default:
                      return;
                  }
                  event.preventDefault();
                  list.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
                  onSelect(tabs[next].id);
                }}
              >
                {name}
              </button>
              <button
                type="button"
                className="note-tab-close"
                aria-label={`关闭标签「${name}」`}
                title="关闭标签，保留笔记"
                onClick={() => onClose(note.id)}
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="m4 4 8 8m0-8-8 8" />
                </svg>
              </button>
            </div>
          );
        })}
      </div>
      <div className="note-tab-actions">
        {tabs.length > 1 && (
          <label className="note-tab-picker" title="切换已打开的笔记">
            <svg
              viewBox="0 0 16 16"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <path d="m3 6 5 5 5-5" />
            </svg>
            <select
              aria-label="切换已打开的笔记"
              value={activeId ?? ""}
              onChange={event => onSelect(event.target.value)}
            >
              {!activeId && (
                <option value="" disabled>
                  选择笔记
                </option>
              )}
              {tabs.map((note, i) => (
                <option value={note.id} key={note.id}>
                  {i + 1}. {note.title.trim() || "未命名笔记"}
                </option>
              ))}
            </select>
          </label>
        )}
        <TabAction label="新建笔记" path="M12 5v14M5 12h14" onClick={onNew} />
        {activeId && (
          <>
            <TabAction
              label={favorite ? "取消收藏" : "收藏笔记"}
              pressed={favorite}
              onClick={onFavorite}
              path="m12 3 2.8 5.8 6.4 1-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-1Z"
            />
            <TabAction
              label={pinned ? "取消置顶" : "置顶笔记"}
              pressed={pinned}
              onClick={onPin}
              path="M8 3h8m-7 0v7l-4 4v1h14v-1l-4-4V3m-3 12v6"
            />
            {split && (
              <TabAction
                label="同步滚动"
                pressed={sync}
                onClick={onSync}
                path="M4 8h16m-4-4 4 4-4 4M20 16H4m4-4-4 4 4 4"
              />
            )}
          </>
        )}
      </div>
    </div>
  );
});
