# What the Library page (/music) shows a user: the library's categories,
# counted where a count means something, and the albums added most recently.
class LibraryOverview
  Category = Data.define(:label, :path, :icon, :count)

  RECENT_ALBUMS = 12

  def initialize(user, routes: Rails.application.routes.url_helpers)
    @user = user
    @routes = routes
  end

  def categories
    @categories ||= [*collections, *listening]
  end

  def recently_added_albums
    @recently_added_albums ||= user.albums.music.recently_added
      .includes(:artist, cover_image_attachment: :blob).limit(RECENT_ALBUMS).load
  end

  private

  attr_reader :user, :routes

  def collections
    [
      Category.new("Playlists", routes.playlists_path, :playlists, user.playlists.count),
      Category.new("Favorites", routes.smart_playlist_path(:favorites), :heart, user.favorite_tracks.count),
      Category.new("Artists", routes.artists_path, :artist, user.artists.music.count),
      Category.new("Albums", routes.albums_path, :album, user.albums.music.count),
      Category.new("Songs", routes.tracks_path, :song, user.tracks.music.count)
    ]
  end

  def listening
    [
      Category.new("Radio", routes.internet_radio_stations_path, :radio, nil),
      Category.new("Podcasts", routes.tv_path(tab: "podcasts"), :podcast, user.artists.podcast.count),
      Category.new("History", routes.play_histories_path, :clock, nil),
      Category.new("Downloads", routes.downloads_path, :download, nil)
    ]
  end
end
