/**
 * 曲库界面（独立的顶层界面，不是弹窗）。
 *
 * 为什么要单独一屏：曲库管的是**一批谱**，记谱 / 对轨管的是**一首谱**——
 * 任务粒度完全不同。挤在弹窗里只能做「挑一首打开」，而曲库要做的
 * 是收、发、备份：导入别人给的压缩包建库、把整首（谱面 + 伴奏 + 标定）
 * 打包发出去。这些动作铺得开才好用。
 *
 * 入口分工：
 *   记谱界面 → 新建 / 打开 / 保存（只动谱面 .jps）
 *   对轨界面 → 打包（谱面 + 伴奏 + 标定 → 一个 .wspack）
 *   曲库界面 → 导入压缩包建库 / 打开 / 打包导出 / 重命名 / 删除
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { saveBytesAsFile } from '../io';
import { audioKey, getAudio, loadAlign, putAudio, saveAlign } from './alignStore';
import { ensureMp3 } from '../mp3';
import { buildPack, packFileName, readPack } from './packBundle';
import {
  describeMeta,
  importLibrary,
  isJpsFile,
  removeLibraryItem,
  restoreLibraryItem,
  flushLibraryWrites,
  searchLibrary,
  useLibraryItems,
  type LibraryItem,
} from './libraryStore';
import { renameLibraryWithAssets } from './renameLibrary';
import {
  currentBackend,
  folderName,
  isPending,
  libraryRootPath,
  onStoreBackendChange,
} from './storeBackend';
import { configureLibraryLocation, initStore } from './storeInit';
import { isPickCancelled } from './storeBackend';
import { pickAndConnectFolder, reconnectFolder } from './storeInit';
import { isBankFile, loadSavedBanks, type BankInfo } from './instrumentBank';
import { BankManagerDialog } from './BankManagerDialog';
import { IS_ANDROID_APP } from '../platform';
import { ThemeToggle } from './ThemeToggle';

interface Props {
  /** 点一首 = 进**播放界面**（只放不编） */
  onOpen: (item: LibraryItem) => void;
  /** 进对轨编辑这首（配伴奏 / 调标定） */
  onEdit: (item: LibraryItem) => void;
  /** 新建空白乐谱：曲库里新增一条并进入曲谱编辑页 */
  onNew: () => void | Promise<void>;
  onNotify: (msg: string) => void;
  /**
   * 带动作按钮的提示（删除后的撤销）。onNotify 只显示一行字，
   * 而「误删了还能救回来」这种必须给人点一下的机会。
   */
  onToast?: (
    kind: 'info' | 'success' | 'error',
    text: string,
    body: string | undefined,
    action?: { label: string; onClick: () => void },
  ) => void;
  /** 全局消息（导入 / 打包的结果就显示在这）：编辑器的底栏这一屏看不到，得自己带一条 */
  msg?: string;
  /**
   * 只读（play.html 的曲库）：不导入 / 不打包 / 不重命名 / 不删除，
   * 只能搜、只能点开播放。查询页不该有编辑权——误触一次就是数据没了。
   */
  readOnly?: boolean;
  /** play.html 的只读模式：点左上角回到动态谱首页 */
  onBackHome?: () => void;
  /** 深浅主题：月亮开关就放在曲库页头 */
  dark: boolean;
  onDark: (dark: boolean) => void;
}

export function LibraryScreen({ onOpen, onEdit, onNew, onNotify, onToast, msg, readOnly, onBackHome, dark, onDark }: Props) {
  /** 订阅式曲库：水合完成 / 任何写入（包括别的页面改的）都会让这里重读 */
  const items = useLibraryItems();
  // 后端状态（连接 / 待授权）变化时重渲染，让存储位置的徽标跟上
  const [, bumpStore] = useState(0);
  useEffect(() => onStoreBackendChange(() => bumpStore((v) => v + 1)), []);
  const storePending = isPending();
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  /** 音色包管理弹窗：装了哪些包 / 移除 / 导入，都收在这一个界面里，不占曲库列表 */
  const [bankOpen, setBankOpen] = useState(false);
  /** 行尾「更多」菜单：同一时刻只开一个，点别处收起 */
  const [menuId, setMenuId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuId) return;
    const close = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuId(null);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menuId]);
  const packRef = useRef<HTMLInputElement>(null);
  const jpsRef = useRef<HTMLInputElement>(null);
  /** 已导入的音色包（.wsbank）：音色下拉里多出来的那些音色就是它们给的 */
  const [banks, setBanks] = useState<BankInfo[]>([]);
  useEffect(() => {
    // 启动时把已导入的包登记回运行时；**等 initStore 探测完存储后端再读**，
    // 否则桌面端会走 local 兜底读到空索引（与 EditorApp 同一个坑，0.3.2 修）
    void initStore()
      .then(() => loadSavedBanks())
      .then((list) => setBanks(list))
      .catch(() => undefined);
  }, []);


  const visible = useMemo(() => searchLibrary(items, query), [items, query]);

  /** 打包导出：谱面 + 标定 + 伴奏（wav 一律压成 mp3 后进包，见 buildPack） */
  const handlePack = async (item: LibraryItem): Promise<void> => {
    setBusy(true); // wav → mp3 压缩要几秒，锁住按钮防重复打包
    try {
      const align = loadAlign(item.name);
      const stems: { name: string; file: File }[] = [];
      for (const ref of align?.audio ?? []) {
        const f = await getAudio(ref.key);
        if (f) stems.push({ name: ref.name, file: f });
      }
      const bytes = await buildPack({ name: item.name, text: item.text, align, stems });
      const r = await saveBytesAsFile(bytes, packFileName(item.name));
      onNotify(
        !r.ok
          ? '打包取消'
          : `已打包 ${packFileName(item.name)}：` +
              (stems.length ? `谱面 + ${stems.length} 条伴奏（mp3）+ 标定` : '只有谱面（这首还没对过轨）'),
      );
    } finally {
      setBusy(false);
    }
  };

  /**
   * 导入打包：谱面进曲库 + 伴奏入库 + 标定写回。
   * 伴奏一律以 mp3 落库——老包里带着 wav 的，入库前先压掉
   * （键 = mp3 文件名:mp3 字节数，与之后播放 / 打包时对得上）。
   */
  const handleImportPack = async (files: FileList | null): Promise<void> => {
    if (!files || files.length === 0) return;
    setBusy(true);
    let ok = 0;
    let jps = 0;
    const bad: string[] = [];
    for (const f of Array.from(files)) {
      try {
        // 音色包走「音色列表」弹窗的独立导入（0.3.4 起入口分开，别在这混着收）
        if (isBankFile(f.name)) {
          bad.push(`${f.name}（音色包请到「音色列表」里导入）`);
          continue;
        }
        // 纯谱面（.jps/.txt）没有伴奏与标定，直接收录进曲库，播放走合成音
        if (isJpsFile(f.name)) {
          if (importLibrary(f.name, await f.text())) jps += 1;
          else bad.push(`${f.name}（写不进曲库）`);
          continue;
        }
        const b = await readPack(new Uint8Array(await f.arrayBuffer()));
        const item = importLibrary(b.name, b.text);
        if (!item) {
          bad.push(`${f.name}（写不进曲库）`);
          continue;
        }
        if (b.align) {
          const audio: { key: string; name: string }[] = [];
          for (const s of b.stems) {
            const mp3 = await ensureMp3(s.file);
            const key = audioKey({ name: mp3.name, size: mp3.size });
            await putAudio(key, mp3);
            audio.push({ key, name: mp3.name });
          }
          saveAlign(item.name, { ...b.align, audio });
        }
        ok += 1;
      } catch (e) {
        bad.push(`${f.name}（${(e as Error).message}）`);
      }
    }
    setBusy(false);
    onNotify(
      bad.length === 0
        ? jps === 0
          ? `已导入 ${ok} 个打包（谱面 + 伴奏 + 标定）`
          : ok === 0
            ? `已收录 ${jps} 份谱面（只有谱，没有伴奏与标定）`
            : `已导入 ${ok} 个打包、${jps} 份谱面`
        : `已导入 ${ok + jps} 项；失败：${bad.join('、')}`,
    );
  };

  /** 直接收 .jps 谱面（没有伴奏与标定，只有谱） */
  const handleImportJps = async (files: FileList | null): Promise<void> => {
    if (!files || files.length === 0) return;
    let ok = 0;
    for (const f of Array.from(files)) {
      if (importLibrary(f.name, await f.text())) ok += 1;
    }
    onNotify(`已收录 ${ok} 份谱面（只有谱，没有伴奏与标定）`);
  };

  const commitRename = async (id: string): Promise<void> => {
    const value = renameValue.trim();
    if (!value) {
      setRenaming(null);
      return;
    }
    if (!await renameLibraryWithAssets(id, value)) {
      onNotify(`未能重命名：名称重复或无法保存，请检查后重试。`);
      return;
    }
    setRenaming(null);
  };

  return (
    <div className="v2-lib-screen">
      <header className="v2-lib-head">
        <span className="v2-lib-title">
        {readOnly ? '曲库（只读）' : '曲库'}
        <span className="v2-lib-count">{items.length} 首</span>
      </span>
        {readOnly && onBackHome ? (
          <button className="v2-btn" onClick={onBackHome} title="回到动态谱演奏">
            ← 动态谱演奏
          </button>
        ) : null}
      <input
          className="v2-lib-search"
          value={query}
          placeholder="搜名字 / 标题"
          onChange={(e) => setQuery(e.target.value)}
        />
        {/*
          曲库存储位置：文件后端（exe / Web 文件夹）下曲库 = 一个文件夹，
          整库迁移 = 拷走它。local 兜底时给一个升级入口；
          文件夹待授权（浏览器重启后）给「重新连接」。
        */}
        {/*
          曲库存储位置：文件后端（exe / Web 文件夹）下曲库 = 一个文件夹，
          整库迁移 = 拷走它。位置要**亮出来**（exe 显示完整路径 + 一键打开），
          别让人猜「到底存哪了」；local 兜底时给升级入口；
          文件夹待授权（浏览器重启后）给「重新连接」。
        */}
        {readOnly ? null : currentBackend() === 'folder' ? (
          <span className="v2-lib-store" title="曲库在这个文件夹里，拷贝它 = 迁移整个曲库">
            📁 {folderName || '曲库文件夹'}
          </span>
        ) : currentBackend() === 'tauri' ? (
          <>
            <span className="v2-lib-store" title={libraryRootPath() ?? '曲库所在目录'}>
              📁 {libraryRootPath() ?? '应用数据目录'}
            </span>
            <button
              className="v2-btn"
              title="在资源管理器里打开曲库文件夹"
              onClick={() => {
                void import('@tauri-apps/api/shell')
                  .then((s) => s.open(libraryRootPath() ?? '.'))
                  .catch((e) => onNotify(`打不开文件夹：${(e as Error).message}`));
              }}
            >
              打开文件夹
            </button>
            <button
              className="v2-btn"
              title="换一个文件夹存放曲库（原曲库自动迁过去）"
              onClick={() => {
                configureLibraryLocation()
                  .then(() => onNotify('曲库位置已更改，原曲库已迁到新位置'))
                  .catch((e) => {
                    // 用户点「取消」不是故障，别弹提示
                    if (!isPickCancelled(e)) onNotify(`没能更改位置：${(e as Error).message}`);
                  });
              }}
            >
              更改位置…
            </button>
          </>
        ) : IS_ANDROID_APP ? (
          // 安卓 App：没有文件夹模式，曲库固定存本机（IndexedDB），照常可用
          <span
            className="v2-lib-store"
            title="曲库存在本机 App 内。卸载 App 会清空——重要曲子请在电脑版曲库用「打包」导出 .wspack 备份"
          >
            📱 曲库存本机 App 内
          </span>
        ) : storePending ? (
          <button className="v2-btn" onClick={() => void reconnectFolder()}>
            重新连接曲库文件夹
          </button>
        ) : (
          <button
            className="v2-btn"
            disabled={busy}
            title="把曲库放进一个真实文件夹：迁移 = 拷贝文件夹（现有歌会自动迁入）"
            onClick={() => {
              pickAndConnectFolder()
                .then(() => onNotify('曲库已放入文件夹——以后迁移只需拷贝它'))
                .catch((e) => {
                  // 用户点「取消」不是故障，别弹提示
                  if (!isPickCancelled(e)) onNotify(`没能连接文件夹：${(e as Error).message}`);
                });
            }}
          >
            把曲库放进文件夹
          </button>
        )}
        {readOnly ? null : (
          <>
            <button
              className="v2-btn"
              disabled={busy}
              title="导入乐谱：.wspack 打包（谱面+伴奏+标定）或 .jps 纯谱面"
              onClick={() => packRef.current?.click()}
            >
              {busy ? '导入中…' : '导入乐谱'}
            </button>
            <button
              className="v2-btn"
              title={`查看已装的音色包，可在这里导入 / 删除${banks.length ? `（已装 ${banks.length} 个）` : ''}`}
              onClick={() => setBankOpen(true)}
            >
              音色列表{banks.length > 0 ? `（${banks.length}）` : ''}
            </button>
            <button
              className="v2-btn"
              title="只收录 .jps 谱面（不含伴奏与标定）"
              onClick={() => jpsRef.current?.click()}
            >
              导入 .jps
            </button>
            <button
              className="v2-btn"
              disabled={busy || creating}
              title="在曲库中新建一份空白乐谱，并进入简谱编辑"
              onClick={() => {
                if (creating) return;
                setCreating(true);
                Promise.resolve(onNew())
                  .catch((e) => onNotify(`新建失败：${(e as Error).message}`))
                  .finally(() => setCreating(false));
              }}
            >
              {creating ? '新建中…' : '新建乐谱'}
            </button>
          </>
        )}
        <input
          ref={packRef}
          type="file"
          accept=".wspack,.zip,.wsbank,.jps,.txt"
          multiple
          hidden
          onChange={(e) => {
            void handleImportPack(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={jpsRef}
          type="file"
          accept=".jps,.txt"
          multiple
          hidden
          onChange={(e) => {
            void handleImportJps(e.target.files);
            e.target.value = '';
          }}
        />
        {/* 深浅主题月亮：统一放页面右上角（所有页面同一个位置，好找） */}
        <ThemeToggle dark={dark} onChange={onDark} />
      </header>

      {msg ? (
        <p className="v2-hint v2-lib-msg" role="status">
          {msg}
        </p>
      ) : null}

      {bankOpen ? (
        <BankManagerDialog banks={banks} onBanks={setBanks} onNotify={onNotify} onClose={() => setBankOpen(false)} />
      ) : null}

      <div className="v2-lib-list">
        {items.length === 0 ? (
          <div className="v2-lib-empty">
            <p className="v2-hint">
              {readOnly
                ? '本机曲库还是空的。此页只读，请在电脑版曲库导入 .wspack（谱面 + 伴奏 + 标定）或 .jps 谱面。'
                : '曲库还是空的。导入一个 .wspack（谱面 + 伴奏 + 标定就都有了），或只导入 .jps 谱面。'}
            </p>
            {readOnly ? null : (
              <button className="v2-btn" onClick={() => packRef.current?.click()}>
                导入乐谱
              </button>
            )}
          </div>
        ) : null}
        {items.length > 0 && visible.length === 0 ? (
          <p className="v2-hint">没有匹配「{query}」的谱面。</p>
        ) : null}

        {visible.map((it) => {
          const align = loadAlign(it.name);
          const hasAudio = (align?.audio?.length ?? 0) > 0;
          return (
            <div className="v2-lib-row" key={it.id}>
              {renaming === it.id ? (
                <input
                  className="v2-lib-rename"
                  autoFocus
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onBlur={() => setRenaming(null)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      // 输入法回车是选字，不该提前提交改名
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      void commitRename(it.id);
                    }
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                />
              ) : (
                <button className="v2-lib-open" onClick={() => onOpen(it)} title="进播放界面（只放不编）">
                  <span className="v2-lib-name">
                    {it.name}
                    {it.meta.broken ? <span className="v2-lib-broken">无法解析</span> : null}
                    {hasAudio ? <span className="v2-lib-tag">有伴奏</span> : null}
                  </span>
                  <span className="v2-lib-meta">{describeMeta(it.meta)}</span>
                </button>
              )}

              {readOnly ? null : confirming === it.id ? (
                <span className="v2-lib-actions">
                  <span className="v2-lib-confirm">删除？</span>
                  <button
                    className="v2-btn is-danger"
                    onClick={async () => {
                      const backup = it;
                      setConfirming(null);
                      if (!removeLibraryItem(backup.id)) {
                        onNotify('删除未保存，请检查曲库存储是否可用');
                        return;
                      }
                      try {
                        await flushLibraryWrites();
                      } catch {
                        onNotify('曲库文件写入失败，请检查文件夹权限后重试保存');
                        return;
                      }
                      // 删都删了，给个 7 秒的后悔药：误触一次不至于整首重导
                      onToast?.('info', `已删除「${backup.name}」`, '几秒内可撤销', {
                        label: '撤销',
                        onClick: () => {
                          if (!restoreLibraryItem(backup)) {
                            onNotify(`撤销失败：${backup.name} 放不回去了`);
                            return;
                          }
                          onNotify(`已恢复「${backup.name}」`);
                        },
                      });
                    }}
                  >
                    是
                  </button>
                  <button className="v2-btn" onClick={() => setConfirming(null)}>
                    否
                  </button>
                </span>
              ) : (
                <span className="v2-lib-actions">
                  {readOnly || IS_ANDROID_APP ? null : (
                    <button
                      className="v2-btn"
                      title={it.meta.broken ? '打开源码修复，原始内容会完整保留' : '进对轨：配伴奏 / 调标定'}
                      onClick={() => onEdit(it)}
                    >
                      {it.meta.broken ? '修复' : '对轨'}
                    </button>
                  )}
                  {readOnly ? null : (
                    <div className="v2-lib-more" ref={menuId === it.id ? menuRef : undefined}>
                      <button
                        className="v2-btn"
                        aria-label="更多操作"
                        aria-expanded={menuId === it.id}
                        aria-haspopup="menu"
                        onClick={() => setMenuId(menuId === it.id ? null : it.id)}
                      >
                        ⋯
                      </button>
                      {menuId === it.id ? (
                        <div className="v2-lib-menu" role="menu">
                          {IS_ANDROID_APP ? null : (
                            <button role="menuitem" onClick={() => { setMenuId(null); void handlePack(it); }}>
                              打包
                            </button>
                          )}
                          <button
                            role="menuitem"
                            onClick={() => {
                              setMenuId(null);
                              setRenaming(it.id);
                              setRenameValue(it.name);
                            }}
                          >
                            重命名
                          </button>
                          <button role="menuitem" onClick={() => { setMenuId(null); setConfirming(it.id); }}>
                            删除
                          </button>
                        </div>
                      ) : null}
                    </div>
                  )}
                </span>
              )}
            </div>
          );
        })}
      </div>

      <p className="v2-hint v2-lib-foot-note">
        {readOnly
          ? '这里是只读曲库：不能导入 / 打包 / 删除。要改内容请在电脑版曲库操作。'
          : '谱面、伴奏、标定都存本机浏览器里（清缓存会丢）。要长期留存或分享给别人，用「打包」导出 .wspack——对方在曲库界面「导入打包」即可完整还原。'}
      </p>
    </div>
  );
}
