import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getJson, send } from "./api";

const favoritesQuery = queryOptions({
  queryKey: ["favorites"],
  queryFn: async () => (await getJson<{ track_ids: number[] }>("/web/favorites")).track_ids,
});

// Whether a song is a favorite, and a tap that changes it. The heart turns at once, and turns back if the
// Worker never took it.
export function useFavorite(trackId: number) {
  const queryClient = useQueryClient();
  const { data: ids = [] } = useQuery(favoritesQuery);
  const favorite = ids.includes(trackId);

  const change = useMutation({
    mutationFn: (add: boolean) => send(add ? "PUT" : "DELETE", `/web/favorites/${trackId}`),
    onMutate: async (add) => {
      await queryClient.cancelQueries({ queryKey: favoritesQuery.queryKey });
      const before = queryClient.getQueryData(favoritesQuery.queryKey);
      queryClient.setQueryData(favoritesQuery.queryKey, (now = []) =>
        add ? [...now, trackId] : now.filter((id) => id !== trackId),
      );
      return { before };
    },
    onError: (_error, _add, context) => queryClient.setQueryData(favoritesQuery.queryKey, context?.before),
    onSettled: () =>
      Promise.all(
        [favoritesQuery.queryKey, ["playlists"], ["playlist", "favorites"]].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      ),
  });

  return { favorite, toggle: () => change.mutate(!favorite) };
}
