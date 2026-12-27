// Fills tracks_search from tracks, artists and albums, the rows TrackSearchIndexService
// writes in Rails. Production's own index has drifted: rows under old artist and album
// names, and rows for deleted tracks. So the import rebuilds it.
export const REBUILD_TRACKS_SEARCH = `DELETE FROM tracks_search;
INSERT INTO tracks_search (track_title, artist_name, album_title, track_id)
  SELECT tracks.title, artists.name, albums.title, tracks.id FROM tracks
  JOIN artists ON artists.id = tracks.artist_id JOIN albums ON albums.id = tracks.album_id;`;
