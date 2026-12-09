class Artist < ApplicationRecord
  include SearchIndexable

  belongs_to :user
  has_many :albums, dependent: :destroy
  has_many :tracks, dependent: :destroy
  has_many :favorites, as: :favorable, dependent: :destroy

  enum :category, {music: "music", podcast: "podcast"}, default: "music"

  CATEGORIES = categories.keys

  SORT_OPTIONS = {
    "name" => "Name",
    "created_at" => "Recently Added"
  }.freeze

  validates :name, presence: true, uniqueness: {scope: :user_id}

  after_update_commit :reindex_tracks_search, if: :saved_change_to_name?

  scope :search, ->(query) {
    where("artists.name LIKE :q", q: "%#{query}%") if query.present?
  }

  # Exact name match, ignoring case, so a repair joins the library's existing
  # row ("CAIFANES") instead of spawning a near-duplicate beside it.
  scope :named, ->(name) { where("LOWER(name) = ?", name.to_s.downcase) }

  # Name order ignores case, as a person reads an A–Z list. SQLite's own order
  # is by byte, which files "abba" after "Zed".
  def self.sorted(column, direction)
    return order(column => direction) unless column == "name"

    name = Arel.sql("artists.name COLLATE NOCASE")
    order((direction == "desc") ? name.desc : name.asc)
  end

  # The one way to turn an artist name into a record. Scoped to the user, so a
  # repair never borrows another library's artist, and case-insensitive, so it
  # does not stack "Mana" beside "Maná".
  def self.find_or_create_named!(user, name)
    user.artists.named(name).first || user.artists.create!(name: name)
  end

  TOP_TRACKS = 10

  # The artist's page leads with these: the most-played songs, then album
  # order (oldest album first) where the plays are even, so an artist nobody
  # has played yet opens with their first album.
  def top_tracks
    tracks.joins(:album).left_joins(:play_histories).group("tracks.id")
      .order(Arel.sql("COUNT(play_histories.id) DESC"), "albums.year", "albums.id", "tracks.disc_number", "tracks.track_number")
      .limit(TOP_TRACKS)
  end

  # The artist's picture: the cover of their most recently added album that
  # has one. Read from the albums in memory, so a list that preloads
  # albums: {cover_image_attachment: :blob} pays nothing per artist. A page
  # that has already loaded the albums its own way passes them in.
  def cover(among: albums)
    among.select { |album| album.cover_image.attached? }.max_by(&:created_at)&.cover_image
  end

  # The letter the A–Z list files the artist under: the name's first letter
  # without its accent ("Édith" under E), else "#" ("2Pac").
  def index_letter
    letter = I18n.transliterate(name.to_s[0].to_s).upcase
    letter.match?(/\A[A-Z]\z/) ? letter : "#"
  end

  private
end
