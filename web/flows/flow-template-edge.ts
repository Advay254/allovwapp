export const edge = (id: string, source: string, target: string, sourceHandle = 'out') => ({
  id,
  source,
  sourceHandle,
  target,
});
