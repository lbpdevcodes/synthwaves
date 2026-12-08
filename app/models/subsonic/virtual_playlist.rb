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

    # Its getPlaylists entry: the count and length come from one database query, so All Tracks never loads the library.
    def entry
      song_count, duration = tracks.unscope(:order).pick(Arel.sql("COUNT(*)"), Arel.sql("SUM(tracks.duration)"))
      {id:, name: NAMES.fetch(id), songCount: song_count, duration: duration.to_i, owner: user.email_address, public: false}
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

    # The newest few playable episodes of each show, newest first, picked in one query however many shows there are.
    def recent_podcast_episodes
      newest = Track.from(ranked_podcast_episodes, :tracks).where("place <= ?", PODCAST_EPISODES_PER_SHOW).select(:id)
      user.tracks.streamable.where(id: newest).order(created_at: :desc)
    end

    # Each playable episode's place in its show, newest first. Episodes added in the same instant go newest id first.
    def ranked_podcast_episodes
      user.tracks.podcast.streamable
        .select(:id, "ROW_NUMBER() OVER (PARTITION BY tracks.artist_id ORDER BY tracks.created_at DESC, tracks.id DESC) AS place")
    end
  end
end
