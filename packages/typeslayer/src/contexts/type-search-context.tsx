import {
  useLocation,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import {
  type ChangeEvent,
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useGetAppStats } from "../hooks/tauri-hooks";

const ID = /^\d+$/;

interface TypeSearch {
  value: string;
  onChange: (
    event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => void;
  onFocus: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
}

const TypeSearchContext = createContext<TypeSearch | null>(null);

/** One text for the field on top of every page and the one in Search Types. What it finds shows right away. */
export const TypeSearchProvider = ({ children }: { children: ReactNode }) => {
  const navigate = useNavigate();
  const { typeId } = useParams({ strict: false });
  const { name }: { name?: string } = useSearch({ strict: false });
  const { data: stats } = useGetAppStats();
  const lastId = stats?.typesCount;
  const isSearchPage = useLocation().pathname.startsWith("/search");
  const shown = isSearchPage ? (typeId ?? name ?? "") : undefined;

  const [text, setText] = useState(shown ?? "");
  /** How many changes of the address are because of the text, and not the other way around */
  const pending = useRef(0);
  /** Only the first letter is worth a step back */
  const isFirst = useRef(true);

  useEffect(() => {
    if (shown !== undefined && pending.current === 0) {
      setText(text => (text.trim() === shown ? text : shown));
    }
  }, [shown]);

  const field = useMemo(() => {
    const search = async (text: string) => {
      setText(text);
      const query = text.trim();
      const replace = !isFirst.current;
      isFirst.current = false;
      pending.current++;
      try {
        if (ID.test(query)) {
          await navigate({
            to: "/search/$typeId",
            params: { typeId: query },
            replace,
          });
        } else {
          await navigate({
            to: "/search",
            search: query ? { name: query } : {},
            replace,
          });
        }
      } finally {
        pending.current--;
      }
    };

    return {
      value: text,
      onChange: ({ target }) => void search(target.value),
      onFocus: () => {
        isFirst.current = true;
      },
      onKeyDown: event => {
        // to the next and the previous id, like in a field for a number
        const change = { ArrowUp: 1, ArrowDown: -1 }[event.key];
        if (change && ID.test(text.trim())) {
          event.preventDefault();
          const next = Number(text) + change;
          void search(String(Math.max(1, Math.min(lastId ?? next, next))));
        }
      },
    } satisfies TypeSearch;
  }, [navigate, text, lastId]);

  return <TypeSearchContext value={field}>{children}</TypeSearchContext>;
};

export const useTypeSearch = () => {
  const field = useContext(TypeSearchContext);
  if (!field) {
    throw new Error("useTypeSearch must be used within a TypeSearchProvider");
  }
  return field;
};
