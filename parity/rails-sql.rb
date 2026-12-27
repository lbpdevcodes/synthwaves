# Prints the SQL Rails runs for a Ruby expression, on the parity copy, so a port can copy Rails'
# statements as they are (with their values inline) instead of rebuilding them. The expression is
# evaluated on the parity user, so `tracks` and `user.tracks` both work. Statements carry data from the copy: keep the output out of commits.
#
#   cd ../synthwaves && DATABASE_URL=sqlite3:../synthwaves-api/tmp/parity/rails.sqlite3 \
#     bundle exec ruby ../synthwaves-api/parity/rails-sql.rb 'user.tracks.by_genre("Rock").order(created_at: :desc).load'
ENV["RAILS_ENV"] = "development"
abort "DATABASE_URL must point at a copy of the snapshot" unless ENV["DATABASE_URL"]
expression = ARGV.fetch(0) { abort "usage: rails-sql.rb '<ruby expression>'" }

require File.expand_path("config/environment", Dir.pwd)
ActiveRecord::Encryption.configure(primary_key: "p" * 32, deterministic_key: "d" * 32, key_derivation_salt: "s" * 32)
# The copy's blobs name the linode service, which development can't reach without its key. Here it is a
# Disk service under tmp/parity/storage, and new blobs go there too, so both sides name new blobs linode
# and nothing reaches the network. (Active Storage builds a blob's service after an attach commits.)
ActiveStorage::Blob.services = ActiveStorage::Service::Registry.new(
  Rails.configuration.active_storage.service_configurations.merge(
    "linode" => {"service" => "Disk", "root" => File.expand_path("../tmp/parity/storage", __dir__)}
  )
)
ActiveStorage::Blob.service = ActiveStorage::Blob.services.fetch(:linode)

user = APIKey.find_by!(name: "parity").user
statements = []
ActiveSupport::Notifications.subscribe("sql.active_record") do |*, payload|
  next if payload[:name] == "SCHEMA" || payload[:sql].match?(/sqlite_master|PRAGMA/)

  sql = payload[:sql].sub(%r{ /\*.*\*/\z}, "")
  (payload[:type_casted_binds] || []).each { |bind| sql = sql.sub("?", bind.is_a?(String) ? "'#{bind.gsub("'", "''")}'" : bind.to_s) }
  statements << sql
end

user.instance_eval(expression)
puts statements
