import type { ReviewWorkflowTemplate } from "@utils/reviewWorkflowConfig";

export function ReviewTemplatePicker({
  items,
  activeId,
  name,
  disabled,
  onNameChange,
  onSelect,
  onSaveAs,
  onRename,
  onDelete,
  onNew,
}: {
  items: ReviewWorkflowTemplate[];
  activeId: string | null;
  name: string;
  disabled: boolean;
  onNameChange: (name: string) => void;
  onSelect: (id: string) => void;
  onSaveAs: () => void;
  onRename: () => void;
  onDelete: () => void;
  onNew: () => void;
}) {
  return (
    <section className="review-template-picker" aria-label="工作流模板">
      <details open>
        <summary className="review-template-summary">
          工作流模板 · {items.find(item => item.id === activeId)?.name ?? "未保存的新工作流"}
        </summary>
        <div className="review-template-fields">
          <label>
            选择工作流模板
            <select
              disabled={disabled}
              value={activeId ?? ""}
              onChange={event => onSelect(event.target.value)}
            >
              <option value="">未保存的新工作流</option>
              {items.map(item => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            模板名称
            <input
              disabled={disabled}
              maxLength={60}
              value={name}
              onChange={event => onNameChange(event.target.value)}
              placeholder="例如：格式检查、内容审核"
            />
          </label>
        </div>
        <div className="review-workflow-actions">
          <button type="button" disabled={disabled} onClick={onNew}>
            新建工作流
          </button>
          <button type="button" disabled={disabled || !name.trim()} onClick={onSaveAs}>
            另存为模板
          </button>
          <button type="button" disabled={disabled || !activeId || !name.trim()} onClick={onRename}>
            重命名模板
          </button>
          <button type="button" disabled={disabled || !activeId} onClick={onDelete}>
            删除模板
          </button>
          <span>{items.length} / 20 个模板</span>
        </div>
        <p>
          模板保存提示词、规则选项、笔记选择与 Python 代码，不保存 API
          Key。切换后需重新预览并确认规则，审核历史保留。
        </p>
      </details>
    </section>
  );
}
