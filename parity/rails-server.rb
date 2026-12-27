# Boots the Rails app, the reference the Worker must match, on a copy of the production
# snapshot. The development credentials have no key, so the throwaway keys below stand in
# (as in synthwaves' spec shim). Nothing in the Rails checkout changes.
#
#   cd ../synthwaves && DATABASE_URL=sqlite3:<copy> bundle exec ruby ../synthwaves-api/parity/rails-server.rb PORT
#
# Puma renames its process to "puma … (tcp://127.0.0.1:PORT)", so stop it by that port's pid.
ENV["RAILS_ENV"] = "development"
abort "DATABASE_URL must point at a copy of the snapshot" unless ENV["DATABASE_URL"]
port = Integer(ARGV.fetch(0))

require File.expand_path("config/environment", Dir.pwd)
ActiveRecord::Encryption.configure(primary_key: "p" * 32, deterministic_key: "d" * 32, key_derivation_salt: "s" * 32)
Rails.application.credentials.define_singleton_method(:secret_key_base) { "k" * 64 }
# The copy's blobs name the linode service, which development can't reach without its key. Here it is a
# Disk service under tmp/parity/storage, and new blobs go there too, so both sides name new blobs linode
# and nothing reaches the network. (Active Storage builds a blob's service after an attach commits.)
ActiveStorage::Blob.services = ActiveStorage::Service::Registry.new(
  Rails.configuration.active_storage.service_configurations.merge(
    "linode" => {"service" => "Disk", "root" => File.expand_path("../tmp/parity/storage", __dir__)}
  )
)
ActiveStorage::Blob.service = ActiveStorage::Blob.services.fetch(:linode)
# YouTube is the fake the sink serves (parity/youtube-fixtures.ts). The copy's users.youtube_api_key is
# encrypted under production's key, which parity doesn't have, so the key reads as one the fake takes.
YoutubeAPIService.send(:remove_const, :BASE_URL)
YoutubeAPIService.const_set(:BASE_URL, "http://127.0.0.1:9137/youtube/v3")
User.prepend(Module.new { def youtube_api_key = "parity-key" })
# Jobs are recorded, never run. Development queues them in its own Solid Queue database, where a local
# job worker would run them against the developer's own data, whose ids mean other records.
ActiveJob::Base.queue_adapter = :test

require "rackup"
Rackup::Handler.get("puma").run(Rails.application, Host: "127.0.0.1", Port: port, Silent: true)
