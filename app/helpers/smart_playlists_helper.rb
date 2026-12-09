module SmartPlaylistsHelper
  # Each smart playlist's art is its icon on a decor fill of its own.
  ART_CLASSES = {
    favorites: "bg-decor-1 text-on-decor-1",
    most_played: "bg-decor-4 text-on-decor-4",
    recently_added: "bg-decor-3 text-on-decor-3",
    unplayed: "bg-decor-5 text-on-decor-5",
    heavy_rotation: "bg-decor-2 text-on-decor-2",
    deep_cuts: "bg-decor-5 text-on-decor-5"
  }.freeze

  def smart_playlist_art_classes(id)
    ART_CLASSES.fetch(id.to_sym, ART_CLASSES[:favorites])
  end
end
