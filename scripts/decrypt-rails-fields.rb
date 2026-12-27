# Decrypts the one column Rails encrypts (users.youtube_api_key) from a production
# snapshot, with the production credentials, so import-production.ts can re-encrypt it
# under the Worker's FIELD_ENCRYPTION_KEY.
#
# Run from the Rails checkout, which holds config/credentials/production.key:
#   cd ../synthwaves && bundle exec ruby ../synthwaves-api/scripts/decrypt-rails-fields.rb SNAPSHOT OUT.json
# OUT.json maps user id to plaintext. It is written with mode 0600; delete it after the import.
require "active_record"
require "active_support/encrypted_configuration"
require "json"
require "sqlite3"

snapshot, out = ARGV
abort "usage: decrypt-rails-fields.rb SNAPSHOT OUT.json" unless snapshot && out

credentials = ActiveSupport::EncryptedConfiguration.new(
  config_path: "config/credentials/production.yml.enc", key_path: "config/credentials/production.key",
  env_key: "RAILS_MASTER_KEY", raise_if_missing_key: true
)
keys = credentials.config.fetch(:active_record_encryption)
# The app runs load_defaults 8.2, which derives keys with SHA256. Set it before configure,
# which builds the key provider: set afterwards, decryption fails its auth tag check.
ActiveRecord::Encryption.config.hash_digest_class = OpenSSL::Digest::SHA256
ActiveRecord::Encryption.configure(**keys.slice(:primary_key, :deterministic_key, :key_derivation_salt))

encryptor = ActiveRecord::Encryption::Encryptor.new
db = SQLite3::Database.new(snapshot, readonly: true)
rows = db.execute("SELECT id, youtube_api_key FROM users WHERE youtube_api_key IS NOT NULL")
plaintexts = rows.to_h { |id, ciphertext| [id.to_s, encryptor.decrypt(ciphertext)] }

File.open(out, "w", 0o600) { |file| file.write(JSON.generate(plaintexts)) }
puts "decrypted #{plaintexts.size} youtube_api_key value(s) -> #{out}"
