/** The parent in the flat tree: a slotted node's slot, a shadow root's host. */
export function flatTreeParent(node: Node): Node | undefined {
  const slot = (node as Element | Text).assignedSlot;
  if (slot) return slot;
  const parent = node.parentNode;
  if (!parent) return undefined;
  // Node types, not constructors: a page may delete its own globals.
  return parent.nodeType === 11 && (parent as ShadowRoot).host
    ? (parent as ShadowRoot).host
    : parent;
}

export function flatTreeParentElement(node: Node): Element | undefined {
  const parent = flatTreeParent(node);
  return parent?.nodeType === 1 ? (parent as Element) : undefined;
}
