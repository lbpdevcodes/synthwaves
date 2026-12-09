module AlbumsHelper
  # An album's genres for its meta line: the genres its tracks are tagged
  # with, else the album's own genre.
  def album_genres(album, genre_tags)
    return genre_tags.map(&:titleize).join(", ") if genre_tags.any?

    album.genre
  end
end
