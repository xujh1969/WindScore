/** 一次导航请求：edge = 滚到曲谱首尾；eventId = 滚到这个事件所在行。
 *  seq 变化才算新请求（连按同一个键也要重新滚）。 */
export type ScrollRequest = { seq: number; edge?: 'start' | 'end'; eventId?: string | null };

/** 跳曲谱首尾时视口该停在哪：滚到顶 / 滚到底（自己钳到可滚范围，
 *  不依赖浏览器把超出 scrollHeight 的赋值悄悄夹回去）。 */
export function edgeScrollTop(edge: 'start' | 'end', scrollHeight: number, clientHeight: number): number {
  return edge === 'start' ? 0 : Math.max(0, scrollHeight - clientHeight);
}

/** 跳小节时把目标行放到视口中部，并钳到可滚范围。 */
export function eventScrollTop(y: number, scrollHeight: number, clientHeight: number): number {
  const max = Math.max(0, scrollHeight - clientHeight);
  return Math.max(0, Math.min(max, y - clientHeight / 2));
}

/** 播放跟随的换行过渡状态：从当前视口位置平滑滚到新行的 target。 */
export type FollowTransition = { from: number; start: number; target: number };

/**
 * 播放跟随的一帧滚动量。换行 / 反复跳段时 target 会阶梯式跳变，
 * 直接赋值会让下一行瞬间被拽到视口中部，演奏者来不及跟住（用户实测）。
 * 改为按时间平滑滚过去：切换当帧先不动，随后 smoothstep 缓缓上移，
 * 到位后只做微量缓动消抖；起播第一帧（!snapped）仍直接到位。
 * 用 performance.now() 而不是 rAF 回调时间戳，避免混合宿主时钟不一致。
 */
export function playFollowScrollTop(
  current: number, target: number, lastTarget: number, snapped: boolean,
  transition: FollowTransition | null, now: number, durationMs = 800,
): { top: number; transition: FollowTransition | null } {
  if (!snapped) return { top: target, transition: null };
  if (Math.abs(target - lastTarget) > 1) {
    if (Math.abs(target - current) <= 2) return { top: target, transition: null };
    return { top: current, transition: { from: current, start: now, target } };
  }
  if (!transition) return { top: current + (target - current) * 0.08, transition: null };
  const p = Math.max(0, Math.min(1, (now - transition.start) / Math.max(1, durationMs)));
  const e = p * p * (3 - 2 * p);
  return { top: transition.from + (transition.target - transition.from) * e, transition: p < 1 ? transition : null };
}
