module ApplicationHelper
  def current_user_playlists
    @current_user_playlists ||= Current.user&.playlists&.order(:name) || []
  end

  # The signed-in user's favorite of this track, album or artist. Every favorite button on a page reads
  # from one lookup, so a list of favorites costs one query, not one per row.
  def current_user_favorite(favorable)
    @current_user_favorites ||= Current.user.favorites.index_by { |f| [f.favorable_type, f.favorable_id] }
    @current_user_favorites[[favorable.class.polymorphic_name, favorable.id]]
  end

  # The signed-in user's folders as a tree, built once per request.
  def current_folder_tree
    @current_folder_tree ||= FolderTree.new(Current.user&.folders&.to_a || [])
  end
end
