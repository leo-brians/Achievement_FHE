pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract AchievementFHE is SepoliaConfig {
    using FHE for euint32;
    using FHE for ebool;

    error NotOwner();
    error NotProvider();
    error Paused();
    error CooldownActive();
    error BatchClosed();
    error BatchFull();
    error InvalidStateHash();
    error StaleVersion();
    error ReplayAttempt();

    event ProviderAdded(address indexed provider);
    event ProviderRemoved(address indexed provider);
    event Paused();
    event Unpaused();
    event CooldownUpdated(uint256 newCooldown);
    event BatchOpened(uint256 indexed batchId, address indexed opener);
    event BatchClosed(uint256 indexed batchId, address indexed closer);
    event AchievementSubmitted(address indexed submitter, uint256 indexed batchId, bytes32 achievementId);
    event DecryptionRequested(uint256 indexed requestId, uint256 indexed batchId, address indexed requester);
    event DecryptionComplete(uint256 indexed requestId, uint256 indexed batchId, uint256 totalScore);
    event AchievementShowcased(address indexed achiever, bytes32 achievementId, bool isHighDifficulty);

    bool public paused;
    uint256 public constant MIN_INTERVAL = 5 minutes;
    uint256 public cooldownInterval = 5 minutes;

    mapping(address => uint256) public lastActionAt;
    mapping(address => bool) public isProvider;
    mapping(uint256 => Batch) public batches;
    mapping(uint256 => DecryptionContext) public decryptionContexts;
    mapping(bytes32 => euint32) public encryptedAchievements;
    mapping(bytes32 => ebool) public encryptedShowcaseFlags;

    struct Batch {
        uint256 id;
        uint256 version;
        bool active;
        euint32 encryptedTotalScore;
        uint256 achievementCount;
        uint256 maxAchievements;
    }

    struct DecryptionContext {
        uint256 batchId;
        uint256 version;
        bytes32 stateHash;
        bool processed;
        address requester;
    }

    modifier onlyOwner() {
        if (msg.sender != owner()) revert NotOwner();
        _;
    }

    modifier onlyProvider() {
        if (!isProvider[msg.sender]) revert NotProvider();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert Paused();
        _;
    }

    modifier checkCooldown() {
        if (block.timestamp < lastActionAt[msg.sender] + cooldownInterval) {
            revert CooldownActive();
        }
        _;
    }

    function setCooldownInterval(uint256 newInterval) external onlyOwner {
        require(newInterval >= MIN_INTERVAL, "Cooldown too short");
        cooldownInterval = newInterval;
        emit CooldownUpdated(newInterval);
    }

    function addProvider(address provider) external onlyOwner {
        isProvider[provider] = true;
        emit ProviderAdded(provider);
    }

    function removeProvider(address provider) external onlyOwner {
        isProvider[provider] = false;
        emit ProviderRemoved(provider);
    }

    function pause() external onlyOwner whenNotPaused {
        paused = true;
        emit Paused();
    }

    function unpause() external onlyOwner {
        require(paused, "Not paused");
        paused = false;
        emit Unpaused();
    }

    function openBatch(uint256 maxAchievements) external onlyProvider whenNotPaused checkCooldown {
        lastActionAt[msg.sender] = block.timestamp;

        uint256 batchId = batchesLength;
        batches[batchId] = Batch({
            id: batchId,
            version: 0,
            active: true,
            encryptedTotalScore: FHE.asEuint32(0),
            achievementCount: 0,
            maxAchievements: maxAchievements
        });
        batchesLength++;

        emit BatchOpened(batchId, msg.sender);
    }

    function closeBatch(uint256 batchId) external onlyProvider whenNotPaused {
        Batch storage batch = batches[batchId];
        require(batch.active, "Batch not active");

        batch.active = false;
        emit BatchClosed(batchId, msg.sender);
    }

    function submitAchievement(
        uint256 batchId,
        bytes32 achievementId,
        euint32 encryptedScore,
        ebool encryptedIsHighDifficulty
    ) external onlyProvider whenNotPaused checkCooldown {
        lastActionAt[msg.sender] = block.timestamp;

        Batch storage batch = batches[batchId];
        require(batch.active, "Batch closed");
        require(batch.achievementCount < batch.maxAchievements, "Batch full");

        encryptedAchievements[achievementId] = encryptedScore;
        encryptedShowcaseFlags[achievementId] = encryptedIsHighDifficulty;

        batch.encryptedTotalScore = FHE.add(batch.encryptedTotalScore, encryptedScore);
        batch.achievementCount++;

        emit AchievementSubmitted(msg.sender, batchId, achievementId);
    }

    function requestBatchDecryption(uint256 batchId) external whenNotPaused checkCooldown {
        lastActionAt[msg.sender] = block.timestamp;

        Batch storage batch = batches[batchId];
        require(!batch.active, "Batch not closed");
        require(batch.achievementCount > 0, "No achievements");

        euint32 memory totalScore = batch.encryptedTotalScore;
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(totalScore);

        bytes32 stateHash = _hashCiphertexts(cts);
        uint256 requestId = FHE.requestDecryption(cts, this.completeDecryption.selector);

        decryptionContexts[requestId] = DecryptionContext({
            batchId: batchId,
            version: batch.version,
            stateHash: stateHash,
            processed: false,
            requester: msg.sender
        });

        emit DecryptionRequested(requestId, batchId, msg.sender);
    }

    function completeDecryption(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        DecryptionContext storage context = decryptionContexts[requestId];
        require(!context.processed, "Request processed");

        Batch storage batch = batches[context.batchId];
        require(batch.version == context.version, "Stale version");

        euint32 memory currentTotalScore = batch.encryptedTotalScore;
        bytes32[] memory currentCts = new bytes32[](1);
        currentCts[0] = FHE.toBytes32(currentTotalScore);

        bytes32 currentStateHash = _hashCiphertexts(currentCts);
        require(currentStateHash == context.stateHash, "State hash mismatch");

        FHE.checkSignatures(requestId, cleartexts, proof);

        uint256 totalScore = abi.decode(cleartexts, (uint256));
        context.processed = true;

        emit DecryptionComplete(requestId, context.batchId, totalScore);
    }

    function showcaseAchievement(
        bytes32 achievementId,
        euint32 encryptedScore,
        ebool encryptedIsHighDifficulty
    ) external whenNotPaused checkCooldown {
        lastActionAt[msg.sender] = block.timestamp;

        encryptedAchievements[achievementId] = encryptedScore;
        encryptedShowcaseFlags[achievementId] = encryptedIsHighDifficulty;

        bytes32[] memory cts = new bytes32[](2);
        cts[0] = FHE.toBytes32(encryptedScore);
        cts[1] = FHE.toBytes32(encryptedIsHighDifficulty);

        bytes32 stateHash = _hashCiphertexts(cts);
        uint256 requestId = FHE.requestDecryption(cts, this.completeShowcase.selector);

        decryptionContexts[requestId] = DecryptionContext({
            batchId: 0, // Not used for showcase
            version: 0, // Not used for showcase
            stateHash: stateHash,
            processed: false,
            requester: msg.sender
        });

        emit DecryptionRequested(requestId, 0, msg.sender);
    }

    function completeShowcase(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        DecryptionContext storage context = decryptionContexts[requestId];
        require(!context.processed, "Request processed");

        (uint256 score, bool isHighDifficulty) = abi.decode(cleartexts, (uint256, bool));
        context.processed = true;

        emit AchievementShowcased(context.requester, bytes32(0), isHighDifficulty);
    }

    function _hashCiphertexts(bytes32[] memory cts) internal pure returns (bytes32) {
        return keccak256(abi.encode(cts, address(this)));
    }

    function _initIfNeeded(euint32 x) internal view returns (euint32) {
        if (!FHE.isInitialized(x)) {
            return FHE.asEuint32(0);
        }
        return x;
    }

    function _requireInitialized(euint32 x, string memory tag) internal view {
        require(FHE.isInitialized(x), string.concat(tag, " not initialized"));
    }

    uint256 public batchesLength = 0;
}