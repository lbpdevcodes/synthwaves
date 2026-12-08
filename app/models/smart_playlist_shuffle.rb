# A user's saved Shuffle of a list the server computes: a smart playlist on the web, or All Tracks, Podcasts or
# Favorites over Subsonic. Those lists have no rows to renumber, so the shuffle saves a seed, and each track's
# place comes from a hash of the seed and its id. A track that joins the list lands at a random place, and two
# lists that share tracks (web and Subsonic Favorites) agree on their order. It lasts until the next Shuffle.
class SmartPlaylistShuffle < ApplicationRecord
  belongs_to :user

  validates :list, presence: true, uniqueness: {scope: :user_id}
  validates :seed, presence: true

  # These ids in the order of the user's shuffle of the list, or as given when the list isn't shuffled.
  def self.arrange(ids, list:)
    shuffle = find_by(list: list.to_s)
    shuffle ? shuffle.arrange(ids) : ids
  end

  def arrange(ids)
    ids.sort_by { |id| [Zlib.crc32("#{seed}:#{id}"), id] }
  end

  # Saves a new seed. With two or more ids the order always differs from the one shown before.
  def reshuffle!(ids, random: Random)
    shown = new_record? ? ids : arrange(ids)
    loop do
      self.seed = random.rand(2**31)
      break if ids.size < 2 || arrange(ids) != shown
    end
    save!
  end
end
