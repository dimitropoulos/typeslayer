import { useParams } from "@tanstack/react-router";
import { type CategoryId, categories } from "./categories";

const fallback = "source_unionTypes";

const categoryOfRoute = (route: string | undefined): CategoryId => {
  if (!route) {
    return fallback;
  }
  const entry = Object.entries(categories).find(
    ([, category]) => category.route === route,
  );
  return entry ? (entry[0] as CategoryId) : fallback;
};

export const useCategory = () => {
  const { categoryId } = useParams({ strict: false });
  return { activeCategory: categoryOfRoute(categoryId) };
};
