/**
 * 资源管理器工具栏新建文件/文件夹的落点目录计算。
 * 与右键菜单的“目标路径”语义保持一致：目录 → 该目录；文件 → 所在目录；无选择 → 工作区根目录。
 */
import { parentRelOf } from '../../shared/fsNames.js'

/** 树中当前选中的条目（文件/目录）。 */
export interface TreeSelection {
  path: string
  type: string
}

/**
 * 计算工具栏“新建文件/新建文件夹”的目标目录。
 * @param selection 当前树选择；null 表示未选择（回到工作区根）
 * @returns 工作区相对目录路径（'' = 工作区根目录）
 */
export function createTargetDir(selection: TreeSelection | null | undefined): string {
  if (!selection || !selection.path) return ''
  return selection.type === 'directory' ? selection.path : parentRelOf(selection.path)
}
