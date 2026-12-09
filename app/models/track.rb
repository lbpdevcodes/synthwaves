class Track < ApplicationRecord
  include Downloadable

  belongs_to :album
  belongs_to :artist
  belongs_to :user
  has_one_attached :audio_file
  has_many :playlist_tracks, dependent: :destroy
  has_many :playlists, through: :playlist_tracks
  has_many :play_histories, dependent: :destroy
  has_many :favorites, as: :favorable, dependent: :destroy
  has_many :taggings, as: :taggable, dependent: :destroy
  has_many :tags, through: :taggings

  validates :title, presence: true
  validate :album_and_artist_in_same_library, if: :library_links_changing?

  scope :music, -> { joins(:artist).merge(Artist.music) }
  scope :podcast, -> { joins(:artist).merge(Artist.podcast) }
  scope :streamable, -> { joins(:audio_file_attachment) }

  scope :by_genre, ->(name) {
    joins(:taggings)
      .joins("INNER JOIN tags ON tags.id = taggings.tag_id")
      .where(tags: {tag_type: "genre", name: name.downcase})
      .distinct
  }
  scope :by_language, ->(lang) { where(language: lang) }
  scope :by_decade, ->(decade) {
    year = decade.to_i
    where(release_year: year..(year + 9))
  }

  SORT_OPTIONS = {
    "title" => "Title",
    "created_at" => "Recently Added"
  }.freeze

  ALBUM_SORT_OPTIONS = {
    "disc_number" => "Track Number",
    "created_at" => "Date Added",
    "title" => "Title",
    "duration" => "Duration"
  }.freeze

  def youtube?
    youtube_video_id.present?
  end

  def self.genre_names
    Tag.genres.joins(:taggings)
      .where(taggings: {taggable_type: "Track"})
      .distinct.order(:name).pluck(:name)
  end

  def self.available_languages
    where.not(language: [nil, ""]).distinct.pluck(:language).sort
  end

  def self.available_decades
    where.not(release_year: nil)
      .pluck(Arel.sql("DISTINCT (release_year / 10) * 10"))
      .sort.reverse
  end

  # Each word matches as a prefix. A query with no words left once FTS5's syntax characters are stripped matches every track.
  scope :search, ->(query) {
    terms = query.to_s.gsub(/["*()]/, "").split
    if terms.any?
      fts_query = terms.map { |term| "\"#{term}\"*" }.join(" ")
      where("tracks.id IN (SELECT CAST(track_id AS INTEGER) FROM tracks_search WHERE tracks_search MATCH ?)", fts_query)
    end
  }

  after_create_commit :convert_audio_if_needed
  after_create_commit :analyze_loudness_if_ready
  after_create_commit :add_to_search_index
  after_create_commit :queue_enrichment
  after_update_commit :update_search_index, if: -> {
    saved_change_to_title? || saved_change_to_album_id? || saved_change_to_artist_id?
  }
  after_destroy_commit :remove_from_search_index

  private

  def library_links_changing?
    will_save_change_to_album_id? || will_save_change_to_artist_id? || will_save_change_to_user_id?
  end

  def album_and_artist_in_same_library
    errors.add(:album, "must be in the same library") if album && album.user_id != user_id
    errors.add(:artist, "must be in the same library") if artist && artist.user_id != user_id
  end

  def queue_enrichment
    MusicBrainzEnrichmentJob.perform_later(id)
  end

  def convert_audio_if_needed
    return unless audio_file.attached?
    return unless AudioConversionJob::CONVERTIBLE_FORMATS.include?(file_format)

    AudioConversionJob.perform_later(id)
  end

  # Converted formats are analyzed at the end of AudioConversionJob instead —
  # the converted file is what will actually stream.
  def analyze_loudness_if_ready
    return unless audio_file.attached?
    return if AudioConversionJob::CONVERTIBLE_FORMATS.include?(file_format)

    LoudnessAnalysisJob.perform_later(id)
  end

  def add_to_search_index
    TrackSearchIndexService.add(self)
  end

  def update_search_index
    TrackSearchIndexService.update(self)
  end

  def remove_from_search_index
    TrackSearchIndexService.remove(self)
  end
end
