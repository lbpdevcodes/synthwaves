module Subsonic
  # A playlist the server builds for each user: All Tracks, Podcasts or Favorites. Clients list and play it like
  # a stored playlist, but it has no rows of its own, so it can't be renamed, edited or deleted.
  class VirtualPlaylist
    NAMES = {"all" => "All Tracks", "podcasts" => "Podcasts", "favorites" => "Favorites"}.freeze
    PODCAST_EPISODES_PER_SHOW = 5

    def self.ids = NAMES.keys

    def self.all(user) = ids.map { new(user, it) }

    attr_reader :id

    def initialize(user, id)
      @user = user
      @id = id
    end

    # Its getPlaylists entry: the counts come from the database, so All Tracks never loads the library.
    def entry
      {id:, name: NAMES.fetch(id), songCount: tracks.count, duration: tracks.sum(:duration).to_i,
       owner: user.email_address, public: false}
    end

    # Its playable tracks, in the order of the user's Shuffle of it, or in its own order. Favorites shares its
    # Shuffle with the web's Favorites smart playlist.
    def songs
      songs = tracks.includes(:album, :artist).to_a
      songs.index_by(&:id).values_at(*user.smart_playlist_shuffles.arrange(songs.map(&:id), list: id))
    end

    # Saves it in a new random order, which lasts until the next Shuffle.
    def shuffle!(random: Random)
      user.smart_playlist_shuffles.find_or_initialize_by(list: id).reshuffle!(tracks.pluck(:id), random:)
    end

    private

    attr_reader :user

    def tracks
      case id
      when "all" then user.tracks.music.streamable.order(:title)
      when "podcasts" then recent_podcast_episodes
      when "favorites" then user.favorite_tracks.streamable
      end
    end

    # The newest few episodes of each show, newest first.
    def recent_podcast_episodes
      newest = user.artists.podcast.pluck(:id).flat_map do |artist_id|
        user.tracks.streamable.where(artist_id:).order(created_at: :desc).limit(PODCAST_EPISODES_PER_SHOW).pluck(:id)
      end
      user.tracks.streamable.where(id: newest).order(created_at: :desc)
    end
  end
end
