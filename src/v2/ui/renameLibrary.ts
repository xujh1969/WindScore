import { DEFAULT_META, parseDsl } from '../dsl';
import { clearAlign, loadAlign, saveAlignChecked, clearAlignChecked } from './alignStore';
import { flushLibraryWrites, normalizeName, readLibrary, renameLibraryItem, uniqueName, updateLibraryItem } from './libraryStore';

/** 曲库名称也是标定索引；先复制关联，再改名，避免丢失伴奏引用。音频文件不用搬动。 */
export async function renameLibraryWithAssets(id: string, value: string): Promise<boolean> {
  const name = normalizeName(value);
  const items = readLibrary();
  const original = items.find(item => item.id === id);
  if (!original || !name || items.some(item => item.id !== id && item.name === name)) return false;
  if (original.name === name) return true;
  const align = loadAlign(original.name);
  const previous = loadAlign(name);
  let copied = false;
  try {
    if (align) await saveAlignChecked(name, align);
    else await clearAlignChecked(name); // 新名称可能遗留一份已删除曲目的标定。
    copied = true;
    const current = readLibrary().find(item => item.id === id);
    if (current?.name !== original.name || !renameLibraryItem(id, name)) throw new Error('曲库已变化或无法保存');
    await flushLibraryWrites();
    if (!readLibrary().some(item => item.name === original.name)) clearAlign(original.name);
    return true;
  } catch {
    if (readLibrary().find(item => item.id === id)?.name === name) {
      renameLibraryItem(id, original.name);
      await flushLibraryWrites().catch(() => undefined);
    }
    if (copied && !readLibrary().some(item => item.name === name)) {
      try {
        if (previous) await saveAlignChecked(name, previous);
        else await clearAlignChecked(name);
      } catch { /* 原名称及其标定仍保留，不能因清理失败报成功。 */ }
    }
    return false;
  }
}

/**
 * 把编辑器里的谱面写回曲库条目，并同步曲名。
 *
 * 只在本次保存真的改了谱面内部 @title（相对曲库条目里记下的摘要标题）且
 * 新标题不是默认占位名时同步条目名：音色 / 伴奏 / 标定仍以条目名为键，
 * 复用 renameLibraryWithAssets 迁移关联；其它情况保持曲库里的名称不变
 * （例如在曲库页手动设置的条目名不会被一次普通保存覆盖）。
 */
export async function saveLibraryScore(
  id: string,
  text: string,
  now = Date.now(),
): Promise<{ ok: boolean; name?: string }> {
  const item = readLibrary().find((it) => it.id === id);
  if (!item) return { ok: false };
  const title = normalizeName(parseDsl(text).score?.meta.title ?? '');
  const previousTitle = normalizeName(item.meta.title ?? '');
  let name = item.name;
  if (title && title !== previousTitle && title !== normalizeName(DEFAULT_META.title)) {
    const taken = readLibrary().filter((it) => it.id !== id).map((it) => it.name);
    const target = uniqueName(title, taken);
    if (target !== item.name && await renameLibraryWithAssets(id, target)) name = target;
  }
  if (!updateLibraryItem(id, text, now)) return { ok: false };
  await flushLibraryWrites().catch(() => undefined);
  return { ok: true, name };
}
