import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Info,
  Leaf,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  SearchX,
  X,
} from "lucide-react";
import { api } from "../services/api";
import { useCatalog } from "../context/CatalogContext";
import { normalizeRestaurant } from "../utils/catalogNormalize";
import {
  PRICE_FILTER_OPTIONS,
  RATING_FILTER_OPTIONS,
  SORT_OPTIONS,
  STATUS_FILTER_OPTIONS,
  hasActiveRestaurantFilters,
} from "../utils/restaurantFilters";
import { cn } from "../utils/cn";
import { Reveal } from "../components/ui/Reveal";
import { EmptyState } from "../components/ui/EmptyState";
import { Button } from "../components/ui/Button";
import { RestaurantCard } from "../components/RestaurantCard";

const PAGE_SIZE = 12;

const selectClass =
  "h-12 w-full appearance-none rounded-2xl border border-ink/12 bg-cream bg-[length:14px] bg-[right_0.95rem_center] bg-no-repeat pl-4 pr-9 text-[0.8125rem] font-semibold text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] transition-all duration-200 focus:border-coral focus:outline-none focus:ring-4 focus:ring-coral/15";
const selectArrow = {
  backgroundImage:
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%237c7467' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
};

function FilterSelect({ label, value, onChange, options }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={selectClass}
      style={selectArrow}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

export default function RestaurantsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { restaurants: catalogRestaurants, dishes: catalogDishes, cities: catalogCities, cuisines: catalogCuisines } =
    useCatalog();

  const [queryInput, setQueryInput] = useState(() => searchParams.get("q") ?? "");
  const [debouncedQuery, setDebouncedQuery] = useState(() => searchParams.get("q") ?? "");
  const [result, setResult] = useState({
    status: "loading",
    data: [],
    pagination: { page: 1, limit: PAGE_SIZE, total: 0, totalPages: 1 },
    facets: { cities: [], cuisines: [] },
    error: null,
  });
  const [reloadKey, setReloadKey] = useState(0);

  const cityOptions = useMemo(
    () => [
      { value: "all", label: "All cities" },
      ...(result.facets.cities.length > 0 ? result.facets.cities : catalogCities).map((city) => ({
        value: city,
        label: city,
      })),
    ],
    [result.facets.cities, catalogCities],
  );
  const cuisineOptions = useMemo(
    () => [
      { value: "all", label: "All cuisines" },
      ...(result.facets.cuisines.length > 0 ? result.facets.cuisines : catalogCuisines).map(
        (cuisine) => ({ value: cuisine, label: cuisine }),
      ),
    ],
    [result.facets.cuisines, catalogCuisines],
  );

  const validCity = cityOptions.some((option) => option.value === searchParams.get("city"));
  const validCuisine = cuisineOptions.some((option) => option.value === searchParams.get("cuisine"));
  const validRating = RATING_FILTER_OPTIONS.some((option) => option.value === searchParams.get("rating"));
  const validPrice = PRICE_FILTER_OPTIONS.some((option) => option.value === searchParams.get("price"));
  const validStatus = STATUS_FILTER_OPTIONS.some((option) => option.value === searchParams.get("status"));
  const validSort = SORT_OPTIONS.some((option) => option.value === searchParams.get("sort"));
  const pageParam = Number(searchParams.get("page") ?? "1");
  const page = Number.isInteger(pageParam) && pageParam > 0 ? pageParam : 1;

  const filters = {
    q: queryInput,
    city: validCity ? searchParams.get("city") : "all",
    cuisine: validCuisine ? searchParams.get("cuisine") : "all",
    minRating: validRating ? searchParams.get("rating") : "any",
    priceBand: validPrice ? searchParams.get("price") : "any",
    vegFriendly: searchParams.get("veg") === "1",
    status: validStatus ? searchParams.get("status") : "all",
    sort: validSort ? searchParams.get("sort") : "recommended",
  };

  useEffect(() => {
    document.title = "Restaurants — Twiggy Genie";
  }, []);

  // Keep the input in sync with the URL when the user navigates (e.g. back button).
  useEffect(() => {
    const urlQuery = searchParams.get("q") ?? "";
    setQueryInput((current) => (current === urlQuery ? current : urlQuery));
  }, [searchParams]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(queryInput.trim()), 250);
    return () => clearTimeout(timer);
  }, [queryInput]);

  useEffect(() => {
    const controller = new AbortController();
    setResult((prev) => ({ ...prev, status: "loading", error: null }));
    api
      .listRestaurants(
        {
          q: debouncedQuery || undefined,
          city: filters.city !== "all" ? filters.city : undefined,
          cuisine: filters.cuisine !== "all" ? filters.cuisine : undefined,
          minRating: filters.minRating !== "any" ? filters.minRating : undefined,
          priceBand: filters.priceBand !== "any" ? filters.priceBand : undefined,
          vegFriendly: filters.vegFriendly || undefined,
          status: filters.status !== "all" ? filters.status : undefined,
          sort: filters.sort,
          page,
          limit: PAGE_SIZE,
        },
        { signal: controller.signal },
      )
      .then((payload) => {
        setResult({
          status: "ready",
          data: (payload.data ?? []).map(normalizeRestaurant).filter(Boolean),
          pagination: payload.pagination ?? { page, limit: PAGE_SIZE, total: 0, totalPages: 1 },
          facets: payload.facets ?? { cities: [], cuisines: [] },
          error: null,
        });
      })
      .catch((error) => {
        if (error?.name === "AbortError") return;
        setResult((prev) => ({ ...prev, status: "error", error }));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    debouncedQuery,
    filters.city,
    filters.cuisine,
    filters.minRating,
    filters.priceBand,
    filters.vegFriendly,
    filters.status,
    filters.sort,
    page,
    reloadKey,
  ]);

  const setParam = (key, value, defaultValue = "all") => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value === null || value === undefined || value === "" || value === defaultValue) next.delete(key);
        else next.set(key, String(value));
        // Any filter/search change starts again from page 1.
        if (key !== "page") next.delete("page");
        return next;
      },
      { replace: true },
    );
  };

  const setPage = (nextPage) => {
    setParam("page", nextPage > 1 ? nextPage : null, "1");
  };

  const resetFilters = () => {
    setQueryInput("");
    setDebouncedQuery("");
    setSearchParams(new URLSearchParams(), { replace: true });
  };

  const filtersActive = hasActiveRestaurantFilters(filters) || page > 1;
  const loadCatalog = useCallback(() => setReloadKey((value) => value + 1), []);
  const totalRegistry = result.status === "loading" ? result.pagination.total : result.pagination.total;

  const { pagination } = result;
  const showingFrom = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const showingTo = Math.min(pagination.page * pagination.limit, pagination.total);

  return (
    <>
      {/* Header */}
      <section className="paper-warm border-b border-ink/[0.06]">
        <div className="container-editorial pb-12 pt-12 lg:pb-16 lg:pt-16">
          <div className="grid gap-8 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-8">
              <p className="eyebrow flex items-center gap-2.5 text-coral">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                Restaurant discovery
              </p>
              <h1 className="display mt-5 max-w-3xl text-balance text-[clamp(2.8rem,5.8vw,4.6rem)] text-ink">
                Find your next <em className="text-coral">favourite</em> kitchen.
              </h1>
              <p className="mt-5 max-w-2xl text-pretty text-base leading-relaxed text-ink-soft">
                {catalogRestaurants.length || pagination.total} kitchens across{" "}
                {(result.facets.cities.length || cityOptions.length - 1) || 6} cities and{" "}
                {(result.facets.cuisines.length || cuisineOptions.length - 1) || 8} cuisines, with{" "}
                {catalogDishes.length ? catalogDishes.length.toLocaleString("en-IN") : "thousands of"} dishes
                across our menus. Search by kitchen, cuisine, city, or dish, then filter by
                rating, price, veg-friendly menus, or open status.
              </p>
            </div>
            <div className="lg:col-span-4">
              <div className="flex items-start gap-3 rounded-[1.5rem] border border-ink/[0.08] bg-cream/75 px-4 py-3.5 text-xs leading-relaxed text-ink-soft">
                <Info size={15} className="mt-0.5 shrink-0 text-coral" aria-hidden="true" />
                <span>
                  <span className="font-semibold text-ink">Smart search.</span> Filter by city,
                  cuisine, rating, price, or dish name — results update as you go.
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Filters + results */}
      <section className="container-editorial pb-24 pt-8 lg:pb-28" aria-label="Restaurant results">
        <div className="rounded-[1.9rem] border border-ink/[0.07] bg-cream p-4 shadow-card sm:p-5">
          <div className="grid gap-3 lg:grid-cols-[1.5fr_1fr_1fr_auto]">
            <div className="relative">
              <Search
                size={18}
                strokeWidth={2}
                aria-hidden="true"
                className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-mute"
              />
              <label htmlFor="restaurant-search" className="sr-only">
                Search restaurants, cuisines, cities or dishes
              </label>
              <input
                id="restaurant-search"
                type="search"
                value={queryInput}
                onChange={(event) => setParam("q", event.target.value, "")}
                placeholder="Search kitchens, cities, cuisines or dishes — try “dosa”"
                autoComplete="off"
                className="h-12 w-full rounded-2xl border border-ink/12 bg-ivory/50 pl-11 pr-10 text-sm text-ink placeholder:text-ink-mute/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] transition-all duration-200 focus:border-coral focus:bg-cream focus:outline-none focus:ring-4 focus:ring-coral/15 [&::-webkit-search-cancel-button]:appearance-none"
              />
              {queryInput && (
                <button
                  type="button"
                  onClick={() => setParam("q", "", "")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-ink-mute transition-colors hover:bg-ink/[0.06] hover:text-ink"
                >
                  <X size={15} aria-hidden="true" />
                </button>
              )}
            </div>

            <FilterSelect
              label="Filter by city"
              value={filters.city}
              onChange={(value) => setParam("city", value)}
              options={cityOptions}
            />

            <FilterSelect
              label="Filter by cuisine"
              value={filters.cuisine}
              onChange={(value) => setParam("cuisine", value)}
              options={cuisineOptions}
            />

            <button
              type="button"
              aria-pressed={filters.vegFriendly}
              title="Veg-friendly = at least half of the kitchen's dishes are vegetarian (derived from dish data)"
              onClick={() => setParam("veg", filters.vegFriendly ? null : "1")}
              className={cn(
                "inline-flex h-12 items-center justify-center gap-2 rounded-2xl border px-5 text-[0.8125rem] font-semibold transition-all duration-300",
                filters.vegFriendly
                  ? "border-moss bg-sage text-moss-deep shadow-[0_10px_20px_-16px_rgba(79,102,80,0.8)]"
                  : "border-ink/12 bg-ivory/50 text-ink-soft hover:border-moss/40 hover:text-moss-deep",
              )}
            >
              <Leaf size={15} strokeWidth={2.1} aria-hidden="true" />
              Veg-friendly
              <span
                className={cn(
                  "ml-1 inline-flex h-5 w-5 items-center justify-center rounded-full border text-[0.625rem]",
                  filters.vegFriendly ? "border-moss/40 bg-moss text-cream" : "border-ink/15 text-transparent",
                )}
                aria-hidden="true"
              >
                ✓
              </span>
            </button>
          </div>

          <div className="mt-3 flex flex-col gap-3 border-t border-ink/[0.07] pt-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="grid gap-3 sm:grid-cols-2 xl:flex xl:flex-wrap lg:grid-cols-4">
              <FilterSelect
                label="Availability"
                value={filters.status}
                onChange={(value) => setParam("status", value)}
                options={STATUS_FILTER_OPTIONS}
              />
              <FilterSelect
                label="Minimum rating"
                value={filters.minRating}
                onChange={(value) => setParam("rating", value, "any")}
                options={RATING_FILTER_OPTIONS}
              />
              <FilterSelect
                label="Price band"
                value={filters.priceBand}
                onChange={(value) => setParam("price", value, "any")}
                options={PRICE_FILTER_OPTIONS}
              />
            </div>
            <div className="flex items-center gap-2.5">
              <div className="min-w-0 flex-1 xl:w-72">
                <FilterSelect
                  label="Sort results"
                  value={filters.sort}
                  onChange={(value) => setParam("sort", value, "recommended")}
                  options={SORT_OPTIONS}
                />
              </div>
              {filtersActive && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-12 shrink-0 items-center gap-1.5 rounded-2xl px-3.5 text-[0.8125rem] font-semibold text-coral-deep transition-colors hover:bg-coral-soft/60"
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-ink-soft" aria-live="polite">
            {result.status === "ready" ? (
              pagination.total === 0 ? (
                <>
                  Showing <span className="font-bold text-ink">0</span> restaurants
                </>
              ) : (
                <>
                  Showing <span className="font-bold text-ink">{showingFrom}–{showingTo}</span> of{" "}
                  <span className="font-bold text-ink">{pagination.total}</span> restaurants
                </>
              )
            ) : result.status === "loading" ? (
              "Loading restaurants…"
            ) : (
              "Results unavailable"
            )}
            {filters.cuisine !== "all" && (
              <>
                {" "}
                · <span className="font-semibold text-ink">{filters.cuisine}</span>
              </>
            )}
            {filters.city !== "all" && (
              <>
                {" "}
                · <span className="font-semibold text-ink">{filters.city}</span>
              </>
            )}
          </p>
          <p className="text-xs text-ink-mute">
            Prices in ₹ · veg-friendly = at least half the menu is vegetarian (derived)
          </p>
        </div>

        {result.status === "error" ? (
          <div
            role="alert"
            className="mt-8 flex flex-col items-center gap-3 rounded-[1.75rem] border border-coral/25 bg-coral-soft/40 px-6 py-10 text-center"
          >
            <AlertTriangle size={26} className="text-coral" aria-hidden="true" />
            <p className="font-display text-2xl font-medium text-ink">We couldn&apos;t load restaurants</p>
            <p className="max-w-lg text-sm text-ink-soft">
              {result.error?.message ?? "Please try again in a moment."}
            </p>
            <Button variant="ink" onClick={loadCatalog}>
              <RefreshCw size={15} aria-hidden="true" />
              Try again
            </Button>
          </div>
        ) : result.status === "loading" && result.data.length === 0 ? (
          <div className="mt-16 flex flex-col items-center gap-3 text-center" role="status">
            <Loader2 size={26} className="animate-spin text-coral" aria-hidden="true" />
            <p className="text-sm font-semibold text-ink-soft">Searching the kitchens…</p>
          </div>
        ) : result.data.length === 0 ? (
          <EmptyState
            className="mt-8"
            icon={SearchX}
            title="No kitchens match that craving"
            description="Try a different city, cuisine or dish, lower the rating filter or switch availability to “Closed now” to view kitchens not currently taking orders."
            action={
              <div className="flex flex-col items-center gap-2.5 sm:flex-row">
                <Button variant="ink" onClick={resetFilters}>
                  Clear all filters
                </Button>
                <Button to="/genie" variant="outline">
                  Ask Genie instead
                </Button>
              </div>
            }
          />
        ) : (
          <ul
            aria-label="Restaurants"
            className={cn(
              "mt-8 grid gap-6 transition-opacity sm:grid-cols-2 lg:grid-cols-3 lg:gap-7",
              result.status === "loading" && "opacity-60",
            )}
            aria-busy={result.status === "loading"}
          >
            {result.data.map((restaurant, index) => (
              <li key={restaurant.id}>
                <Reveal delay={Math.min(index, 5) * 0.05} y={20} className="h-full">
                  <RestaurantCard restaurant={restaurant} className="h-full" />
                </Reveal>
              </li>
            ))}
          </ul>
        )}

        {result.status === "ready" && pagination.totalPages > 1 && (
          <nav
            aria-label="Restaurant pages"
            className="mt-10 flex items-center justify-center gap-3"
          >
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(pagination.page - 1)}
              disabled={pagination.page <= 1}
              aria-label="Previous page"
            >
              <ChevronLeft size={15} aria-hidden="true" />
              Previous
            </Button>
            <span className="text-xs font-semibold text-ink-soft" aria-live="polite">
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(pagination.page + 1)}
              disabled={pagination.page >= pagination.totalPages}
              aria-label="Next page"
            >
              Next
              <ChevronRight size={15} aria-hidden="true" />
            </Button>
          </nav>
        )}

        <p className="mt-10 flex items-start gap-2 text-xs leading-relaxed text-ink-mute">
          <Info size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            Search covers restaurant names, cities, cuisines and dish names only — never descriptions.
            Closed kitchens stay browsable but cannot accept items until they reopen. Photos are
            illustrative.
          </span>
        </p>
      </section>
    </>
  );
}
