# A smart playlist's ordered track ids, narrowed to those a search matches by title, artist or album. The matches
# keep the list's order, which may be the user's saved Shuffle, and each keeps its place in the whole list, so a
# match reads as the 37th song, not the 1st.
class SmartPlaylistSearch
  attr_reader :query

  def initialize(track_ids:, query:)
    @track_ids = track_ids
    @query = query
  end

  def matching_ids
    return track_ids if query.blank?

    track_ids & Track.search(query).where(id: track_ids).pluck(:id)
  end

  def total = track_ids.size

  def place(track_id)
    @places ||= track_ids.each.with_index(1).to_h
    @places[track_id]
  end

  private

  attr_reader :track_ids
end
