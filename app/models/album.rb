class Album < ApplicationRecord
  include SearchIndexable

  belongs_to :artist
  belongs_to :user
  has_many :tracks, dependent: :destroy
  has_one_attached :cover_image
  has_many :favorites, as: :favorable, dependent: :destroy

  SORT_OPTIONS = {
    "title" => "Title",
    "year" => "Year",
    "created_at" => "Recently Added"
  }.freeze

  validates :title, presence: true, uniqueness: {scope: :artist_id}
  validate :artist_in_same_library, if: :library_links_changing?

  after_update_commit :reassign_tracks_to_artist, if: :saved_change_to_artist_id?
  after_update_commit :reindex_tracks_search, if: -> {
    saved_change_to_title? || saved_change_to_artist_id?
  }

  scope :music, -> { joins(:artist).merge(Artist.music) }
  scope :podcast, -> { joins(:artist).merge(Artist.podcast) }
  # Release order, newest first, as Apple Music shelves an artist's albums.
  scope :newest_first, -> { order(year: :desc, created_at: :desc) }
  scope :with_streamable_tracks, -> { joins(:tracks).merge(Track.streamable).distinct }
  scope :search, ->(query) {
    where("albums.title LIKE :q", q: "%#{query}%") if query.present?
  }
  # Albums by when their newest track arrived, newest first: an album that
  # gains a track counts as just added.
  scope :recently_added, -> {
    joins(:tracks)
      .select("albums.*, MAX(tracks.created_at) AS latest_track_at")
      .group("albums.id")
      .order("latest_track_at DESC")
  }

  # What Subsonic clients cache cover art under. Attaching or removing a cover
  # touches the album, so a changed cover reaches every device under a new key.
  def cover_art_id
    "#{id}-#{updated_at.to_i}"
  end

  MORE_BY_ARTIST = 12

  # The shelf under an album page, as on Apple Music: the artist's other
  # albums, newest first.
  def more_by_artist
    artist.albums.where.not(id: id).newest_first
      .includes(cover_image_attachment: :blob).limit(MORE_BY_ARTIST)
  end

  def multi_disc?
    tracks.distinct.count(:disc_number) > 1
  end

  private

  def library_links_changing?
    will_save_change_to_artist_id? || will_save_change_to_user_id?
  end

  def artist_in_same_library
    errors.add(:artist, "must be in the same library") if artist && artist.user_id != user_id
  end

  def reassign_tracks_to_artist
    tracks.update_all(artist_id: artist_id, user_id: user_id)
  end
end
