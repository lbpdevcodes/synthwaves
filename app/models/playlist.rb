class Playlist < ApplicationRecord
  belongs_to :user
  has_many :playlist_tracks, -> { order(:position) }, dependent: :destroy
  has_many :tracks, through: :playlist_tracks

  validates :name, presence: true

  def add_track(track)
    return nil if playlist_tracks.exists?(track: track)

    next_position = (playlist_tracks.maximum(:position) || 0) + 1
    playlist_tracks.create!(track: track, position: next_position)
  end

  def add_tracks(tracks)
    next_position = (playlist_tracks.maximum(:position) || 0) + 1
    existing_ids = playlist_tracks.where(track_id: tracks.map(&:id)).pluck(:track_id).to_set
    added = 0

    tracks.each do |track|
      next if existing_ids.include?(track.id)
      playlist_tracks.create!(track: track, position: next_position)
      next_position += 1
      added += 1
    end
    added
  end

  # True when ids name each entry exactly once. reorder! needs this: an entry
  # left out would keep a position the others are being numbered onto.
  def lists_every_entry?(playlist_track_ids)
    playlist_track_ids.map(&:to_i).sort == playlist_tracks.pluck(:id).sort
  end

  # Numbers the given entries 1..N in the order given. Ids from another
  # playlist are ignored. Each entry goes to a negative position first, so the
  # unique [playlist_id, position] index never sees two rows on one position.
  def reorder!(playlist_track_ids)
    transaction do
      playlist_track_ids.each_with_index do |id, index|
        playlist_tracks.where(id: id).update_all(position: -(index + 1))
      end
      playlist_track_ids.each_with_index do |id, index|
        playlist_tracks.where(id: id).update_all(position: index + 1)
      end
    end
  end

  # Saves the entries in a random order, numbered 1..N. With two or more
  # entries the order always changes: a shuffle that comes out the same is
  # rotated by one, so a press of Shuffle never looks like it did nothing.
  def shuffle!(random: Random)
    current = playlist_tracks.ids
    order = current.shuffle(random: random)
    order = order.rotate if order == current
    reorder!(order)
  end

  # Moves one entry to the position another entry holds now, shifting the
  # entries in between by one. A position past either end lands at that end.
  # The moving entry waits at 0 while the others shift through negatives.
  def move_track!(playlist_track, to:)
    from = playlist_track.position
    target = to.to_i.clamp(*position_bounds)
    return if target == from

    transaction do
      playlist_track.update_columns(position: 0)
      shift_between(from, target)
      playlist_track.update_columns(position: target)
    end
  end

  # Swaps an entry with its neighbour above or below, wherever that neighbour
  # sits: on another page, or past a gap in the numbering.
  def step_track!(playlist_track, direction)
    neighbour = neighbour_of(playlist_track, direction)
    move_track!(playlist_track, to: neighbour.position) if neighbour
  end

  # Removes one entry and closes the gap it leaves, so positions stay 1..N.
  # The later rows go negative first, as the reorder code does: the unique
  # [playlist_id, position] index is checked row by row, and the order an
  # UPDATE visits rows in is up to the database.
  def remove_track(playlist_track)
    transaction do
      playlist_track.destroy!
      later = playlist_tracks.where("position > ?", playlist_track.position)
      later.update_all("position = -(position - 1)")
      playlist_tracks.where("position < 0").update_all("position = -position")
    end
  end

  # Sets the playlist's exact contents (positions 1..N, duplicates allowed).
  # delete_all + insert_all bypass counter_cache callbacks and the counter
  # column is read-only, so reset_counters writes it in the same transaction.
  def replace_tracks(track_ids)
    transaction do
      playlist_tracks.delete_all
      playlist_tracks.insert_all(
        track_ids.each_with_index.map { |track_id, index| {track_id: track_id, position: index + 1} }
      )
      Playlist.reset_counters(id, :playlist_tracks, touch: true)
    end
    track_ids.size
  end

  def random_cover_track
    tracks.joins(album: :cover_image_attachment).order("RANDOM()").first
  end

  def cover_albums(limit = 4)
    Album.where(id:
      playlist_tracks
        .joins(track: {album: :cover_image_attachment})
        .order(:position)
        .select("DISTINCT albums.id")
        .limit(limit)).includes(cover_image_attachment: :blob)
  end

  def self.preload_cover_albums(playlists, limit: 4)
    playlist_ids = playlists.map(&:id)
    return {} if playlist_ids.empty?

    # Load playlist_tracks with album ids, ordered by position
    rows = PlaylistTrack
      .where(playlist_id: playlist_ids)
      .joins(track: {album: :cover_image_attachment})
      .order(:playlist_id, :position)
      .pluck(:playlist_id, "albums.id")

    # Group by playlist, deduplicate albums, take first `limit` per playlist
    album_ids_by_playlist = {}
    rows.each do |playlist_id, album_id|
      ids = (album_ids_by_playlist[playlist_id] ||= [])
      ids << album_id unless ids.include?(album_id) || ids.size >= limit
    end

    # Bulk-load albums
    all_album_ids = album_ids_by_playlist.values.flatten.uniq
    albums_by_id = Album.where(id: all_album_ids)
      .includes(cover_image_attachment: :blob)
      .index_by(&:id)

    # Build result hash preserving order
    result = {}
    playlist_ids.each do |pid|
      ordered_ids = album_ids_by_playlist[pid] || []
      result[pid] = ordered_ids.filter_map { |aid| albums_by_id[aid] }
    end
    result
  end

  SORT_OPTIONS = {
    "name" => "Name",
    "playlist_tracks_count" => "Track Count",
    "updated_at" => "Recently Updated",
    "created_at" => "Recently Created"
  }.freeze

  scope :search, ->(query) {
    where("playlists.name LIKE :q", q: "%#{query}%") if query.present?
  }

  private

  def position_bounds
    playlist_tracks.unscope(:order).pick(Arel.sql("MIN(position)"), Arel.sql("MAX(position)"))
  end

  def neighbour_of(playlist_track, direction)
    if direction.to_s == "up"
      playlist_tracks.where("position < ?", playlist_track.position).last
    else
      playlist_tracks.where("position > ?", playlist_track.position).first
    end
  end

  # Closes the slot a moving entry left at `from` and opens one at `to`.
  def shift_between(from, to)
    range, step = (from < to) ? [(from + 1)..to, -1] : [to..(from - 1), 1]
    playlist_tracks.where(position: range).update_all(["position = -(position + ?)", step])
    playlist_tracks.where("position < 0").update_all("position = -position")
  end
end
