class SmartPlaylistService
  DEFINITIONS = {
    favorites: {
      name: "Favorites",
      description: "Every track you've marked as a favorite",
      icon: "heart"
    },
    most_played: {
      name: "Most Played",
      description: "Your all-time most listened tracks",
      icon: "fire"
    },
    recently_added: {
      name: "Recently Added",
      description: "Tracks added in the last 30 days",
      icon: "sparkles"
    },
    unplayed: {
      name: "Unplayed",
      description: "Tracks you haven't listened to yet",
      icon: "question-mark"
    },
    heavy_rotation: {
      name: "Heavy Rotation",
      description: "Frequently played in the last 2 weeks",
      icon: "refresh"
    },
    deep_cuts: {
      name: "Deep Cuts",
      description: "Tracks played only once or twice",
      icon: "eye"
    }
  }.freeze

  def self.call(user:, playlist_id:, limit: 50)
    new(user: user, playlist_id: playlist_id, limit: limit).call
  end

  def self.all_definitions
    DEFINITIONS
  end

  def initialize(user:, playlist_id:, limit:)
    @user = user
    @playlist_id = playlist_id.to_sym
    @limit = limit
  end

  def self.track_ids(user:, playlist_id:) = new(user:, playlist_id:, limit: 50).track_ids

  def self.shuffle!(user:, playlist_id:, random: Random) = new(user:, playlist_id:, limit: 50).shuffle!(random:)

  def call
    return Track.none unless DEFINITIONS.key?(@playlist_id)

    send(@playlist_id)
  end

  # The list's track ids, in the order of the user's Shuffle of it, or in the list's own order.
  def track_ids
    @user.smart_playlist_shuffles.arrange(call.pluck(:id), list: @playlist_id)
  end

  # Saves the list in a new random order, which lasts until the next Shuffle.
  def shuffle!(random: Random)
    @user.smart_playlist_shuffles.find_or_initialize_by(list: @playlist_id.to_s).reshuffle!(call.pluck(:id), random:)
  end

  private

  def favorites
    @user.favorite_tracks
  end

  def most_played
    Track.music
      .joins(:play_histories)
      .where(play_histories: {user_id: @user.id})
      .group("tracks.id")
      .order(Arel.sql("COUNT(*) DESC"))
      .limit(@limit)
  end

  def recently_added
    @user.tracks.music
      .where("tracks.created_at >= ?", 30.days.ago)
      .order(created_at: :desc)
      .limit(@limit)
  end

  def unplayed
    @user.tracks.music
      .where.not(id: @user.play_histories.select(:track_id))
      .order(created_at: :desc)
      .limit(@limit)
  end

  def heavy_rotation
    Track.music
      .joins(:play_histories)
      .where(play_histories: {user_id: @user.id, played_at: 2.weeks.ago..})
      .group("tracks.id")
      .having(Arel.sql("COUNT(*) >= 3"))
      .order(Arel.sql("COUNT(*) DESC"))
      .limit(@limit)
  end

  def deep_cuts
    Track.music
      .joins(:play_histories)
      .where(play_histories: {user_id: @user.id})
      .group("tracks.id")
      .having(Arel.sql("COUNT(*) BETWEEN 1 AND 2"))
      .order(Arel.sql("MAX(play_histories.played_at) DESC"))
      .limit(@limit)
  end
end
