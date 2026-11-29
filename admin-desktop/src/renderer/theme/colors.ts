export const colors = {
  brand: { primary: '#FF5A0A', secondary: '#FF6A00', soft: '#FFF4ED', tint: '#FFF9F5' },
  text: { primary: '#17191D', secondary: '#717784', quiet: '#9AA0AA', inverse: '#FFFFFF' },
  surface: { canvas: '#F7F8FA', base: '#FFFFFF', subtle: '#FAFBFC', raised: '#FFFFFF' },
  border: { default: '#E6E8EC', strong: '#D5D9E0', focus: '#FF8A50' },
  status: { success: '#20B15A', warning: '#F59E0B', danger: '#EF4444', info: '#3B82F6', violet: '#7C5CFC' },
} as const;

export type ColorTokens = typeof colors;
