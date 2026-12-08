Rails.application.routes.draw do
  constraints AdminConstraint.new do
    mount Quarterdeck::Engine => "/quarterdeck"
  end

  # Music routes
  get :music, to: "music#show"
  resources :artists, only: [:index, :show, :new, :create, :edit, :update, :destroy]
  resources :albums, only: [:index, :show, :new, :create, :edit, :update, :destroy] do
    member do
      post :create_playlist
      post :merge
      post :refresh
      post :fetch_cover
      post :download_audio
    end
  end
  resources :track_uploads, only: [:new, :create]
  resources :tracks, only: [:index, :show, :new, :create, :edit, :update, :destroy] do
    member do
      get :stream
      get :download
      get :lyrics
      post :enrich
    end
    resource :playlist_menu, only: :show
  end
  resources :downloads, only: [:index, :create, :show, :destroy] do
    member { get :file }
  end
  resources :playlists do
    post :merge, on: :member
    post :shuffle, on: :member
    resources :tracks, controller: "playlist_tracks", only: [:create, :update, :destroy], as: :tracks
  end
  resources :podcasts, only: [:show]
  resources :external_streams, only: [:index, :new, :create, :destroy] do
    resource :stream, only: [:show], controller: "external_stream_proxy"
  end
  get :tv, to: "tv#show"
  resources :folders, only: [:show, :new, :create, :edit, :update, :destroy] do
    resources :uploads, only: [:new, :create], controller: "folder_uploads"
    resources :videos, only: [:new, :create], controller: "folder_videos"
  end
  resources :videos, only: [:new, :create, :show, :edit, :update, :destroy] do
    member do
      get :stream
    end
    resource :folder, only: [:update, :destroy], controller: "video_folders"
    resources :subtitles, only: [:show, :create, :destroy], controller: "video_subtitles"
  end
  resources :internet_radio_stations, only: [:index, :show, :edit, :update, :destroy], path: "internet-radio" do
    collection do
      post :import
      post :import_url
    end
    resource :stream, only: [:show], controller: "internet_radio_streams"
  end
  resources :youtube_imports, only: [:new, :create] do
    collection do
      get :search
    end
  end
  resources :favorites, only: [:index, :create, :destroy]
  resources :taggings, only: [:create, :destroy]
  resources :play_histories, only: [:index, :create]
  get "search/dropdown", to: "search#dropdown"
  get :search, to: "search#index"
  get :stats, to: "stats#show"
  get "stats/videos", to: "video_stats#show", as: :video_stats
  get :library, to: "library#show"
  resources :smart_playlists, only: [:index, :show], path: "smart-playlists" do
    post :shuffle, on: :member
  end
  get "turbo-native/path-configuration", to: "turbo_native#path_configuration"
  draw :subsonic

  draw :madmin
  # API routes
  namespace :api do
    namespace :v1 do
      post "auth/token", to: "auth#create"
      post "auth/native_token", to: "auth#native_token"
      get "native/credentials", to: "native#credentials"
      resources :device_sign_ins, only: :create
      resource :device_sign_in_claim, only: :create

      resource :me, controller: "profile", only: [:show, :update]

      resources :artists, only: [:index, :show, :create, :update, :destroy] do
        resource :merge, controller: "artist_merges", only: [:create]
      end
      resources :albums, only: [:index, :show, :create, :update, :destroy] do
        resource :merge, controller: "album_merges", only: [:create]
        resource :cover, controller: "album_covers", only: [:update, :destroy]
      end
      resources :tracks, only: [:index, :show, :create, :update, :destroy] do
        get :stream, on: :member
        post :audio, on: :member
      end

      resources :playlists, only: [:index, :show, :create, :update, :destroy] do
        resources :tracks, controller: "playlist_tracks", only: [:create, :destroy], as: :playlist_tracks
        resource :track_order, controller: "playlist_track_orders", only: [:update]
        resource :shuffle, controller: "playlist_shuffles", only: [:create]
        resource :merge, controller: "playlist_merges", only: [:create]
      end

      resources :favorites, only: [:index, :create, :destroy]
      resources :play_histories, only: [:index, :create]
      resources :tags, only: [:index]
      resources :taggings, only: [:create, :destroy]

      resource :track_metadata, controller: "track_metadata", only: [:show]
      resource :stats, only: [:show]

      post "youtube_imports", to: "youtube_imports#create"

      get :search, to: "search#index"
    end
    namespace :import do
      resources :tracks, only: [:create]
      resources :playlists, only: [:create]
      resources :direct_uploads, only: [:create]
      resource :multipart_upload, only: [:create, :destroy] do
        scope module: :multipart_uploads do
          resources :parts, only: [:create]
          resource :completion, only: [:create]
        end
      end
      resources :videos, only: [:create] do
        resources :subtitles, only: [:create]
      end
    end
  end

  # Remote MCP surface for LLM agents. HTTP Basic APIKey auth, not session
  # or JWT auth. POST-only, stateless JSON-RPC responses (no SSE); other
  # verbs 405. The constant is AgentGateway (not Mcp*) because "mcp" is an
  # inflection-risky path segment for Zeitwerk.
  post "/mcp", to: "agent_gateway#create", defaults: {format: :json}
  match "/mcp", to: "agent_gateway#method_not_allowed", via: [:get, :put, :patch, :delete]

  # API keys management
  resources :api_keys, only: [:index, :new, :create, :destroy]

  resource :profile, only: [:show, :edit, :update]
  # Where someone signed in on the web enters the code a TV shows.
  resource :link, only: [:show, :create], controller: "device_links"
  resource :registration, only: [:new, :create, :destroy]
  resource :session
  resources :passwords, param: :token
  get "/home", to: "home#show", as: :home
  root "static/landing#show"

  get :privacy, to: "static/privacy#show"

  # The Mac app lives in object storage. Installed copies read their update
  # feed through here, so the files can move without stranding one. 302s,
  # because the targets change with each release.
  mac_app = "https://lbpdev.us-mia-1.linodeobjects.com/synthwaves/latest"
  get "/download", to: redirect("#{mac_app}/synthwaves.fm.dmg", status: 302), format: false
  get "/appcast.xml", to: redirect("#{mac_app}/appcast.xml", status: 302), format: false

  namespace :static do
    resource :landing, only: [:show], controller: "landing"
  end

  # Define your application routes per the DSL in https://guides.rubyonrails.org/routing.html

  # Reveal health status on /up that returns 200 if the app boots with no exceptions, otherwise 500.
  # Can be used by load balancers and uptime monitors to verify that the app is live.
  get "up" => "rails/health#show", :as => :rails_health_check

  # Render dynamic PWA files from app/views/pwa/*
  get "manifest" => "rails/pwa#manifest", :as => :pwa_manifest
  get "service-worker" => "rails/pwa#service_worker", :as => :pwa_service_worker

  # Defines the root path route ("/")
  # root "posts#index"
end
