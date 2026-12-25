// What people have called each tree. A community may have several tree lists (an old
// inventory, an arborist's quote), and they can disagree. Everything here comes from the
// `trees` part of map.json and each tree's `names`, so no list is special to the code.

export const LISTS_DISAGREE = 'The lists disagree';
const BOTH_AGREE = 'Both lists agree';
const ON_NEITHER = 'On neither list';

/** The kind of tree a name belongs to, such as "Oak" for "Pin oak". Unlisted names are their own kind. */
export function familyOf(trees, name) {
  for (const [family, names] of Object.entries(trees.families || {})) if (family === name || names.includes(name)) return family;
  return name;
}

export const listById = (trees, id) => (trees.lists || []).find((l) => l.id === id);
export const nameOn = (tree, id) => tree.names?.[id]?.name;

/** Which line of a list's color key a tree falls on. */
export function listKey(trees, list, tree) {
  const name = nameOn(tree, list.id);
  if (!name) return list.none.label;
  if (list.colors[name]) return name;
  const family = familyOf(trees, name);
  return list.colors[family] ? family : list.other.label;
}

/** Which line of a two-list comparison a tree falls on. */
export function compareKey(trees, [one, two], tree) {
  const a = nameOn(tree, one.id);
  const b = nameOn(tree, two.id);
  if (a && b) return familyOf(trees, a) === familyOf(trees, b) ? BOTH_AGREE : LISTS_DISAGREE;
  return a ? `Only ${one.short} names it` : b ? `Only ${two.short} names it` : ON_NEITHER;
}

/**
 * How a tree layer sorts and colors trees: { colors, keyOf(tree, index), counts }.
 * `near` holds each tree's distance to the nearest building in meters, for "close" layers.
 */
export function treeMode(trees, layer, near = []) {
  if (layer.mode === 'list') {
    const list = listById(trees, layer.list);
    return { colors: { ...list.colors, [list.other.label]: list.other.color, [list.none.label]: list.none.color }, keyOf: (t) => listKey(trees, list, t), counts: true };
  }
  if (layer.mode === 'compare') {
    const lists = layer.lists.map((id) => listById(trees, id));
    const colors = {
      [LISTS_DISAGREE]: '#C8462F',
      [`Only ${lists[0].short} names it`]: '#3F7FB0',
      [`Only ${lists[1].short} names it`]: '#E0B93A',
      [BOTH_AGREE]: '#3E8E5A',
      [ON_NEITHER]: '#A9AFA0',
    };
    return { colors, keyOf: (t) => compareKey(trees, lists, t), counts: true };
  }
  if (layer.mode === 'close') {
    const close = `Within ${layer.within} feet`;
    return { colors: { [close]: '#C8462F', 'Other trees': '#A9AFA0' }, keyOf: (t, i) => (near[i] * 3.28084 < layer.within && t.h > 2.5 ? close : 'Other trees'), counts: true };
  }
  return null;
}

/** Evergreens are drawn as cones. Where no list names a tree, its measured shape decides. The build writes `cone` when it keeps a list's names to fewer people. */
export function isCone(trees, tree) {
  if (tree.cone !== undefined) return tree.cone;
  const named = (trees.lists || []).map((l) => nameOn(tree, l.id)).find(Boolean);
  return named ? (trees.conifers || []).includes(named) : tree.pt < 0.3 && tree.h > 3;
}
