import { createContext, useContext } from 'react';

export interface ThemeContextValue {
  isDark: boolean;
  toggleTheme: () => void;
}

export const ThemeContext = createContext<ThemeContextValue>({
  isDark: false,
  toggleTheme: () => {
    // Default context fallback overridden by ThemeContext.Provider in App.tsx.
    void 0;
  },
});

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
