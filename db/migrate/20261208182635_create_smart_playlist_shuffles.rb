# A user's saved Shuffle of a list the server computes (a smart playlist, or All Tracks, Podcasts or Favorites
# over Subsonic). The list has no rows to renumber, so the shuffle keeps the seed that orders it.
class CreateSmartPlaylistShuffles < ActiveRecord::Migration[8.2]
  def change
    create_table :smart_playlist_shuffles do |t|
      t.references :user, null: false, foreign_key: true, index: false
      t.string :list, null: false
      t.integer :seed, null: false
      t.timestamps
    end
    add_index :smart_playlist_shuffles, [:user_id, :list], unique: true
  end
end
