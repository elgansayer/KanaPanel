import { createContext, useContext, useState, type ReactNode } from 'react';

const emptyKeys: ReadonlySet<string> = new Set();
const ReaderTranslationContext = createContext({
  revealedKeys: emptyKeys,
  setRevealed: (_key: string, _visible: boolean) => {},
});

/** Keeps each reveal with its sentence as readers move between views of the same chapter. */
export function ReaderTranslationVisibility({ scope, children }: { scope: string; children: ReactNode }) {
  const [reveals, setReveals] = useState({ scope, keys: emptyKeys });
  if (reveals.scope !== scope) setReveals({ scope, keys: emptyKeys });

  return (
    <ReaderTranslationContext.Provider value={{
      revealedKeys: reveals.scope === scope ? reveals.keys : emptyKeys,
      setRevealed: (key, visible) => {
        setReveals((current) => {
          if (current.scope !== scope || current.keys.has(key) === visible) return current;
          const keys = new Set(current.keys);
          if (visible) keys.add(key);
          else keys.delete(key);
          return { scope, keys };
        });
      },
    }}>
      {children}
    </ReaderTranslationContext.Provider>
  );
}

export const useReaderTranslationVisibility = () => useContext(ReaderTranslationContext);
